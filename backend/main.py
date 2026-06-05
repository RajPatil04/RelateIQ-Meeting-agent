import os
import json
import logging
import io
from dotenv import load_dotenv
load_dotenv()

from fastapi import FastAPI, BackgroundTasks, HTTPException, Body, File, UploadFile, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from typing import Optional, List

# Setup Logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("relateiq.main")

# Import App Modules
from app.database.database import (
    init_db, create_chat, get_chats, delete_chat, 
    get_messages, add_message, update_chat_title
)
from app.memory.hindsight_client import HindsightRESTClient
from app.agents.groq_client import GroqClient
from app.memory.memory_manager import MemoryManager
from app.prompts.system_prompts import MAIN_CHAT_SYSTEM_PROMPT
from app.utils.pdf_generator import generate_meeting_brief_pdf
from app.utils.pdf_parser import extract_text_from_pdf_bytes


# Initialize FastAPI App
app = FastAPI(title="RELATEIQ API", version="1.0.0")

# CORS Middleware for React Integration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # In development, allow all origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Startup Lifespan Event
@app.on_event("startup")
def startup_event():
    init_db()
    logger.info("SQLite Database initialized.")

# Initialize Clients
hindsight_client = HindsightRESTClient()
groq_client = GroqClient()
memory_manager = MemoryManager(hindsight_client, groq_client)

# Pydantic schemas
class ChatRequest(BaseModel):
    message: str
    chat_id: Optional[str] = None

class NewChatRequest(BaseModel):
    title: Optional[str] = "New Chat"

# Endpoints

@app.post("/chat")
async def chat_endpoint(request: ChatRequest, background_tasks: BackgroundTasks):
    """
    Main chat completion endpoint.
    Recalls memories, streams response from Groq, saves to DB,
    and runs a background task to extract/retain new memories.
    """
    chat_id = request.chat_id
    user_msg = request.message.strip()

    if not user_msg:
        raise HTTPException(status_code=400, detail="Message cannot be empty")

    # If chat_id is not provided, create a new chat session
    is_new_chat = False
    if not chat_id:
        chat_id = create_chat()
        is_new_chat = True
        logger.info(f"Created new chat session: {chat_id}")

    # 1. Retrieve Relevant Memories
    memories_context = await memory_manager.get_context_for_query(user_msg)
    
    # Run conflict detection if context is present
    conflict_data = None
    if memories_context and memories_context != "No previous relevant memories found.":
        try:
            conflict_data = await memory_manager.check_for_conflict(user_msg, memories_context)
        except Exception as e:
            logger.exception("Error checking for conflicts.")
    
    # 2. Fetch Chat History from SQLite
    history = get_messages(chat_id)
    
    # 3. Add User message to database
    add_message(chat_id, "user", user_msg)

    # 4. If new chat, automatically update the title based on the first user message
    if is_new_chat:
        # Create a simple title (first 30 characters)
        simple_title = user_msg[:30] + "..." if len(user_msg) > 30 else user_msg
        update_chat_title(chat_id, simple_title)

    # 5. Build prompt list for Groq
    prompt_messages = []
    
    # Add System Prompt with Memories Context
    system_prompt = MAIN_CHAT_SYSTEM_PROMPT.format(memories_context=memories_context)
    prompt_messages.append({"role": "system", "content": system_prompt})
    
    # Add History (limit to last 15 messages for token budget)
    for msg in history[-15:]:
        prompt_messages.append({"role": msg["role"], "content": msg["content"]})
        
    # Add the current message
    prompt_messages.append({"role": "user", "content": user_msg})

    # 6. Stream Response Generator
    async def sse_generator():
        # First send metadata (chat ID and if it is new, plus the retrieved context)
        meta_payload = {
            'type': 'meta',
            'chat_id': chat_id,
            'is_new_chat': is_new_chat,
            'memories_context': memories_context
        }
        if conflict_data:
            meta_payload['conflict'] = conflict_data
            
        yield f"data: {json.dumps(meta_payload)}\n\n"
        
        full_assistant_response = []
        async for chunk in groq_client.chat_completion_stream(prompt_messages):
            full_assistant_response.append(chunk)
            yield f"data: {json.dumps({'type': 'chunk', 'text': chunk})}\n\n"
            
        assistant_content = "".join(full_assistant_response)
        
        # Save assistant's complete response to database
        add_message(chat_id, "assistant", assistant_content)
        
        # 7. Extract memories inline (synchronous to yield confirmations in stream)
        retained = await memory_manager.extract_and_retain_memories(user_msg)
        if retained:
            meetings = sum(1 for r in retained if r["type"] == "meeting")
            contacts = sum(1 for r in retained if r["type"] == "contact")
            promises = sum(1 for r in retained if r["type"] == "promise")
            action_items = sum(1 for r in retained if r["type"] == "action_item")
            decisions = sum(1 for r in retained if r["type"] == "decision")
            
            lines = []
            if meetings > 0:
                lines.append("✔ Meeting stored")
            if contacts > 0:
                lines.append("✔ Contact saved")
            if promises > 0:
                lines.append(f"✔ {promises} promise(s) detected")
            if action_items > 0:
                lines.append(f"✔ {action_items} action item(s) created")
            if decisions > 0:
                lines.append(f"✔ {decisions} decision(s) recorded")
                
            summary = "\n".join(lines)
            yield f"data: {json.dumps({'type': 'memory_extracted', 'summary': summary, 'retained': retained})}\n\n"
        
        yield f"data: {json.dumps({'type': 'done'})}\n\n"

    return StreamingResponse(sse_generator(), media_type="text/event-stream")

@app.post("/new-chat")
def create_new_chat(request: NewChatRequest):
    """
    Creates a new chat session.
    """
    title = request.title or "New Chat"
    chat_id = create_chat(title=title)
    return {"chat_id": chat_id, "title": title}

@app.get("/chat-history")
def get_chat_history():
    """
    Returns all chat sessions and their messages.
    """
    chats = get_chats()
    for chat in chats:
        chat["messages"] = get_messages(chat["id"])
    return chats

@app.get("/memories")
async def get_memories():
    """
    Retrieve all memories from Hindsight Memory bank.
    """
    try:
        memories = await hindsight_client.list_memories()
        
        # Format for Memory Explorer
        formatted_memories = []
        for mem in memories:
            meta = mem.get("metadata") or {}
            
            # Resolve type with fallback to tags
            m_type = meta.get("type")
            if not m_type and mem.get("tags"):
                m_type = mem.get("tags")[0]
            if not m_type or m_type not in ["meeting", "contact", "promise", "action_item", "decision"]:
                m_type = "meeting"
                
            # Clean content text (strip vector details suffix if present)
            text = mem.get("text") or mem.get("content") or ""
            if " | " in text and mem.get("type") == "world":
                text = text.split(" | ")[0]
                
            timestamp = mem.get("mentioned_at") or meta.get("retained_at") or ""
            formatted_memories.append({
                "id": mem.get("id"),
                "content": text,
                "type": m_type,
                "timestamp": timestamp,
                "source": meta.get("source", "chat"),
                "contact": meta.get("contact", ""),
                "meeting": meta.get("meeting", "")
            })
        return formatted_memories
    except Exception as e:
        logger.exception("Error getting memories list.")
        raise HTTPException(status_code=500, detail=str(e))

@app.delete("/chats/{chat_id}")
def delete_chat_session(chat_id: str):
    """
    Delete a chat session and its messages.
    """
    delete_chat(chat_id)
    return {"status": "success"}

@app.get("/chats/{chat_id}/meeting-context")
async def get_meeting_context(chat_id: str):
    """
    Dynamically analyze the chat history, find the active contact, and retrieve
    relevant meeting summaries, pending promises, and open action items.
    """
    history = get_messages(chat_id)
    if not history:
        return {"contact": None, "last_meeting": None, "promises": [], "action_items": []}
        
    chat_text = "\n".join([f"{msg['role']}: {msg['content']}" for msg in history[-10:]])
    
    # Ask Groq to identify the active contact name
    prompt = [
        {"role": "system", "content": "You are a precise contact detector. Analyze the conversation history and output the name of the main active contact mentioned (e.g. 'John', 'Alice'). Respond with ONLY the name. If no contact is active or discussed, respond with 'None'."},
        {"role": "user", "content": chat_text}
    ]
    
    try:
        contact_name = await groq_client.chat_completion(prompt)
        contact_name = contact_name.strip().replace("'", "").replace('"', "")
        
        if not contact_name or contact_name.lower() == "none" or len(contact_name) > 30:
            return {"contact": None, "last_meeting": None, "promises": [], "action_items": []}
            
        # Query all memories
        memories = await hindsight_client.list_memories()
        
        # Filter memories matching contact name
        contact_memories = []
        for mem in memories:
            meta = mem.get("metadata") or {}
            m_contact = meta.get("contact") or ""
            text = mem.get("text") or mem.get("content") or ""
            if (m_contact.lower() == contact_name.lower()) or (contact_name.lower() in text.lower()):
                contact_memories.append(mem)
                
        # Group contact memories
        last_meeting = None
        promises = []
        action_items = []
        
        # Sort by timestamp descending
        contact_memories.sort(key=lambda m: m.get("mentioned_at") or (m.get("metadata") or {}).get("retained_at") or "", reverse=True)
        
        for mem in contact_memories:
            meta = mem.get("metadata") or {}
            
            # Resolve type with fallback to tags
            m_type = meta.get("type", "").lower()
            if not m_type and mem.get("tags"):
                m_type = mem.get("tags")[0].lower()
                
            # Clean content text (strip vector details suffix if present)
            text = mem.get("text") or mem.get("content") or ""
            if " | " in text and mem.get("type") == "world":
                text = text.split(" | ")[0]
            
            if m_type == "meeting" and not last_meeting:
                last_meeting = text
            elif m_type == "promise":
                promises.append(text)
            elif m_type == "action_item" or m_type == "actionitem":
                action_items.append(text)
                
        return {
            "contact": contact_name,
            "last_meeting": last_meeting or f"No meeting notes recorded for {contact_name}",
            "promises": promises,
            "action_items": action_items
        }
    except Exception as e:
        logger.exception("Error loading active meeting context.")
        return {"contact": None, "last_meeting": None, "promises": [], "action_items": []}

@app.post("/test-memory")
async def test_memory_endpoint(
    content: str = Body(..., embed=True), 
    category: str = Body("meeting", embed=True),
    contact: Optional[str] = Body(None, embed=True),
    meeting: Optional[str] = Body(None, embed=True)
):
    """
    Directly retain a memory (for testing or debugging).
    """
    res = await hindsight_client.retain(content=content, category=category, contact=contact, meeting=meeting)
    return res

@app.get("/chats/{chat_id}/export-brief")
async def export_meeting_brief(chat_id: str):
    """
    Generate a Pre-Meeting Brief PDF for the active contact in the chat.
    """
    history = get_messages(chat_id)
    if not history:
        raise HTTPException(status_code=404, detail="No chat history found for this session")
        
    chat_text = "\n".join([f"{msg['role']}: {msg['content']}" for msg in history[-10:]])
    
    # Identify contact
    prompt = [
        {"role": "system", "content": "You are a precise contact detector. Analyze the conversation history and output the name of the main active contact mentioned (e.g. 'John', 'Alice'). Respond with ONLY the name. If no contact is active or discussed, respond with 'None'."},
        {"role": "user", "content": chat_text}
    ]
    
    try:
        contact_name = await groq_client.chat_completion(prompt)
        contact_name = contact_name.strip().replace("'", "").replace('"', "")
        
        if not contact_name or contact_name.lower() == "none" or len(contact_name) > 30:
            raise HTTPException(status_code=400, detail="No active contact found in this chat session to generate a brief")
            
        # Query all memories
        memories = await hindsight_client.list_memories()
        
        # Filter memories matching contact name
        contact_memories = []
        for mem in memories:
            meta = mem.get("metadata") or {}
            m_contact = meta.get("contact") or ""
            text = mem.get("text") or mem.get("content") or ""
            if (m_contact.lower() == contact_name.lower()) or (contact_name.lower() in text.lower()):
                contact_memories.append(mem)
                
        # Group contact memories
        last_meeting = None
        promises = []
        action_items = []
        
        # Sort by timestamp descending
        contact_memories.sort(key=lambda m: m.get("mentioned_at") or (m.get("metadata") or {}).get("retained_at") or "", reverse=True)
        
        for mem in contact_memories:
            meta = mem.get("metadata") or {}
            m_type = meta.get("type", "").lower()
            if not m_type and mem.get("tags"):
                m_type = mem.get("tags")[0].lower()
                
            text = mem.get("text") or mem.get("content") or ""
            if " | " in text and mem.get("type") == "world":
                text = text.split(" | ")[0]
            
            if m_type == "meeting" and not last_meeting:
                last_meeting = text
            elif m_type == "promise":
                promises.append(text)
            elif m_type == "action_item" or m_type == "actionitem":
                action_items.append(text)
                
        # Generate Suggested Agenda
        agenda = f"1. Review recent updates with {contact_name}\n2. Follow up on pending commitments\n3. Set goals and outline next steps"
        
        if not groq_client.client:
            # Local mock agenda in offline mode
            agenda = (
                f"1. Follow up on John's promise regarding the API documentation.\n"
                f"2. Discuss the pending budget approval process.\n"
                f"3. Confirm timeline for the next major milestone."
            ) if contact_name.lower() == "john" else (
                f"1. Establish project alignment with {contact_name}.\n"
                f"2. Review open tasks and set key responsibilities.\n"
                f"3. Schedule the next follow-up sync."
            )
        else:
            agenda_prompt = f"""You are an expert executive meeting assistant.
Analyze the following meeting context with "{contact_name}" and generate a concise, professional, numbered suggested agenda (3-5 items) for their upcoming meeting.

Context:
- Last Meeting Summary: {last_meeting or 'No meeting notes recorded.'}
- Pending Promises: {', '.join(promises) if promises else 'None'}
- Open Action Items: {', '.join(action_items) if action_items else 'None'}

Format your response as a simple list of numbered items (e.g., "1. Follow up on... \n2. Review...") and nothing else. Do not include markdown code block formatting or introductory text."""
            
            try:
                agenda_messages = [
                    {"role": "system", "content": "You are a precise, professional executive assistant. Output bulleted agendas only."},
                    {"role": "user", "content": agenda_prompt}
                ]
                groq_response = await groq_client.chat_completion(agenda_messages)
                if groq_response and "Error connecting to Groq API" not in groq_response:
                    agenda = groq_response.strip()
            except Exception as e:
                logger.exception("Error generating suggested agenda via Groq.")
                
        # Generate PDF Bytes
        pdf_bytes = generate_meeting_brief_pdf(
            contact_name=contact_name,
            last_meeting=last_meeting or "No meeting notes recorded.",
            promises=promises,
            action_items=action_items,
            suggested_agenda=agenda
        )
        
        # Stream the PDF response
        return StreamingResponse(
            io.BytesIO(pdf_bytes),
            media_type="application/pdf",
            headers={"Content-Disposition": f"attachment; filename=Meeting_Brief_{contact_name}.pdf"}
        )
        
    except HTTPException as he:
        raise he
    except Exception as e:
        logger.exception("Failed to export meeting brief PDF.")
        raise HTTPException(status_code=500, detail=f"Failed to generate PDF: {str(e)}")

@app.post("/upload-document")
async def upload_document(
    file: UploadFile = File(...),
    contact_name: Optional[str] = Form(None),
    meeting_name: Optional[str] = Form(None)
):
    """
    Upload a text or PDF meeting document, extract key long-term facts
    using Groq, and sync them into the Hindsight vector memory bank.
    """
    filename = file.filename
    content_type = file.content_type
    
    # 1. Read file bytes
    file_bytes = await file.read()
    
    # 2. Extract text content based on file extension/type
    text = ""
    if filename.endswith(".pdf") or content_type == "application/pdf":
        try:
            text = extract_text_from_pdf_bytes(file_bytes)
        except Exception as e:
            logger.exception(f"Error parsing PDF: {filename}")
            raise HTTPException(status_code=400, detail=f"Failed to read PDF file: {str(e)}")
    elif filename.endswith((".txt", ".md")) or content_type in ("text/plain", "text/markdown"):
        try:
            text = file_bytes.decode("utf-8")
        except UnicodeDecodeError:
            try:
                text = file_bytes.decode("latin-1")
            except Exception:
                raise HTTPException(status_code=400, detail="Failed to decode text file. Ensure it is UTF-8 or ASCII encoded.")
    else:
        raise HTTPException(status_code=400, detail="Unsupported file format. Please upload a .pdf, .txt, or .md file.")
        
    text = text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="Uploaded file is empty or contains no extractable text.")
        
    # Limit text size to prevent token overflow (e.g. max 15000 chars)
    if len(text) > 15000:
        text = text[:15000] + "\n... [truncated for token safety]"
        
    # 3. Use Groq to extract structured facts
    contact_ctx = contact_name or ""
    meeting_ctx = meeting_name or ""
    
    extraction_prompt = f"""You are an expert AI Meeting Document Analyzer.
Your task is to analyze the following text extracted from a shared meeting document (e.g. transcript, slides, project brief):
---
"{text}"
---

Identify and extract key long-term facts, agreements, commitments, or action items.
Only extract facts that are long-term and useful. Do NOT extract conversational filler or generic boilerplate.

Output the extracted memories as a JSON list of objects, each containing:
- "content": the concise fact statement written in the third person (e.g. "John promised to send the API documentation by Friday", "User needs to send John the slides")
- "type": must be exactly one of: "meeting", "contact", "promise", "action_item", "decision"
- "contact": "{contact_ctx}" (or another name if specifically mentioned in that fact), or an empty string.
- "meeting": "{meeting_ctx}" (or another meeting name if mentioned), or an empty string.

If there are no details to extract, return an empty list: [].
Return ONLY the raw JSON list, no markdown wrapper (do NOT wrap in ```json)."""

    messages = [
        {"role": "system", "content": "You are a precise JSON extractor. Output valid raw JSON lists only."},
        {"role": "user", "content": extraction_prompt}
    ]
    
    retained_items = []
    try:
        # If offline mock mode
        if not groq_client.client:
            # Local offline mock parsing logic
            extracted = []
            text_lower = text.lower()
            
            # Simulate finding promises/action items based on simple matches
            if "promise" in text_lower or "will send" in text_lower or "will deliver" in text_lower:
                extracted.append({
                    "content": f"{contact_ctx or 'John'} committed to deliver project deliverables outlined in the document.",
                    "type": "promise",
                    "contact": contact_ctx,
                    "meeting": meeting_ctx
                })
            if "decided" in text_lower or "decision" in text_lower or "agree" in text_lower:
                extracted.append({
                    "content": f"The team decided to adopt the specifications specified in {filename}.",
                    "type": "decision",
                    "contact": contact_ctx,
                    "meeting": meeting_ctx
                })
            if "todo" in text_lower or "must write" in text_lower or "action item" in text_lower or "task" in text_lower:
                extracted.append({
                    "content": f"Complete task actions from document {filename}.",
                    "type": "action_item",
                    "contact": contact_ctx,
                    "meeting": meeting_ctx
                })
                
            # If text is simple sample text:
            if "alice will write the test suite by thursday" in text_lower:
                extracted = [
                    {
                        "content": "Alice promised to write the test suite by Thursday.",
                        "type": "action_item",
                        "contact": "Alice",
                        "meeting": meeting_ctx
                    },
                    {
                        "content": "The team decided to use React 19 for the frontend development.",
                        "type": "decision",
                        "contact": contact_ctx,
                        "meeting": meeting_ctx
                    }
                ]
            
            if not extracted:
                extracted.append({
                    "content": f"Uploaded meeting document: {filename} containing key reference summaries.",
                    "type": "meeting",
                    "contact": contact_ctx,
                    "meeting": meeting_ctx
                })
        else:
            response_text = await groq_client.chat_completion(messages)
            clean_text = response_text.strip()
            
            # Clean markdown code block wraps
            if clean_text.startswith("```"):
                lines = clean_text.splitlines()
                if lines[0].startswith("```"):
                    lines = lines[1:]
                if lines[-1].startswith("```"):
                    lines = lines[:-1]
                clean_text = "\n".join(lines).strip()
                
            if not clean_text or clean_text == "[]":
                return []
                
            extracted = json.loads(clean_text)
            
        if not isinstance(extracted, list):
            logger.warning(f"Extracted document memories is not a list: {extracted}")
            return []
            
        for item in extracted:
            content = item.get("content")
            m_type = item.get("type", "meeting")
            m_contact = item.get("contact", "") or contact_ctx
            m_meeting = item.get("meeting", "") or meeting_ctx
            
            # Normalize types
            if m_type not in ["meeting", "contact", "promise", "action_item", "decision"]:
                m_type = "meeting"
                
            if content:
                stored = await hindsight_client.retain(
                    content=content,
                    category=m_type,
                    source="document_upload",
                    contact=m_contact,
                    meeting=m_meeting
                )
                retained_items.append({
                    "content": content,
                    "type": m_type,
                    "contact": m_contact,
                    "meeting": m_meeting,
                    "id": stored.get("id")
                })
                logger.info(f"Retained Doc Memory: [{m_type.upper()}] contact='{m_contact}' content='{content}'")
                
        return retained_items
        
    except json.JSONDecodeError:
        logger.error(f"Failed to parse JSON from document memory extraction response: {response_text}")
        raise HTTPException(status_code=500, detail="Failed to extract structured tasks from document. LLM output format error.")
    except Exception as e:
        logger.exception("Error during document memory extraction and retention.")
        raise HTTPException(status_code=500, detail=str(e))


