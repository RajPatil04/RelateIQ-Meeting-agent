import json
import logging
from typing import List, Dict, Any, Optional
from app.memory.hindsight_client import HindsightRESTClient
from app.agents.groq_client import GroqClient

logger = logging.getLogger("relateiq.memory_manager")

class MemoryManager:
    """
    Manages memory operations:
    1. Recalls relevant memories from Hindsight to build LLM context.
    2. Uses Groq to automatically extract new facts/preferences/notes from user messages
       and retains them in Hindsight.
    """
    def __init__(self, hindsight_client: HindsightRESTClient, groq_client: GroqClient):
        self.hindsight = hindsight_client
        self.groq = groq_client

    async def get_context_for_query(self, query: str, bank_id: Optional[str] = None) -> str:
        """
        Recall relevant memories and format them into a context block.
        """
        try:
            memories = await self.hindsight.recall(query, bank_id=bank_id, limit=8)
            if not memories:
                return "No previous relevant memories found."
            
            context_lines = []
            for mem in memories:
                # Retrieve details
                text = mem.get("text") or mem.get("content") or ""
                meta = mem.get("metadata") or {}
                m_type = meta.get("type", "Fact")
                timestamp = mem.get("mentioned_at") or meta.get("retained_at") or "Unknown Date"
                contact = meta.get("contact") or ""
                meeting = meta.get("meeting") or ""
                
                # Format date nicely
                if "T" in timestamp:
                    timestamp = timestamp.split("T")[0]
                
                line = f"- [{m_type.upper()}] {text} (Date: {timestamp}"
                if contact:
                    line += f", Contact: {contact}"
                if meeting:
                    line += f", Meeting: {meeting}"
                line += ")"
                
                context_lines.append(line)
            
            return "\n".join(context_lines)
        except Exception as e:
            logger.exception("Error building context from memories.")
            return "Error retrieving relevant memories."

    async def extract_and_retain_memories(self, user_message: str, bank_id: Optional[str] = None) -> List[Dict[str, Any]]:
        """
        Send user message to Groq to extract meeting-specific details (meetings, contacts, promises, action items, decisions)
        and retain them in Hindsight Memory.
        """
        extraction_prompt = f"""You are an expert AI Meeting Extraction Agent.
Your task is to analyze the user's latest chat message and extract any entities or notes related to:
1. Meetings occurred or scheduled
2. Contacts mentioned (names and details)
3. Promises made (commitments John made to user, or user made to John)
4. Action Items (things that need to be done)
5. Decisions made (agreements reached)

Only extract facts, promises, or notes that are long-term and useful. Do NOT extract conversational filler.

For the following User Message, extract any relevant details:
"{user_message}"

Output the extracted memories as a JSON list of objects, each containing:
- "content": the concise fact statement written in the third person (e.g. "John promised to send the API documentation by Friday", "User needs to send John the slides"). If referring to the AI helper or assistant, always refer to them as "Nexus" (never as "assistant", "AI", "AI agent", or "relateiq-bank").
- "type": must be exactly one of: "meeting", "contact", "promise", "action_item", "decision"
- "contact": the name of the main contact associated with this memory (e.g., "John"), or an empty string if none.
- "meeting": the name or details of the associated meeting (e.g., "Meeting with John"), or an empty string if none.

If there are no details to extract, return an empty list: [].
Return ONLY the raw JSON list, no markdown wrapper (do NOT wrap in ```json)."""

        messages = [
            {"role": "system", "content": "You are a precise JSON extractor. Output valid raw JSON lists only."},
            {"role": "user", "content": extraction_prompt}
        ]

        retained_items = []
        try:
            response_text = await self.groq.chat_completion(messages)
            
            # Clean response text if LLM wrapped it in markdown code block
            clean_text = response_text.strip()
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
                logger.warning(f"Extracted memories is not a list: {extracted}")
                return []

            for item in extracted:
                content = item.get("content")
                m_type = item.get("type", "meeting")
                contact = item.get("contact", "")
                meeting = item.get("meeting", "")
                
                # Normalize types to match expected formats
                if m_type not in ["meeting", "contact", "promise", "action_item", "decision"]:
                    m_type = "meeting"

                if content:
                    stored = await self.hindsight.retain(
                        content=content,
                        bank_id=bank_id,
                        category=m_type,
                        source="chat",
                        contact=contact,
                        meeting=meeting
                    )
                    retained_items.append({
                        "content": content,
                        "type": m_type,
                        "contact": contact,
                        "meeting": meeting,
                        "id": stored.get("id")
                    })
                    logger.info(f"Retained Meeting Memory: [{m_type.upper()}] contact='{contact}' content='{content}'")
            
            return retained_items
        except json.JSONDecodeError:
            logger.error(f"Failed to parse JSON from memory extraction response: {response_text}")
            return []
        except Exception as e:
            logger.exception("Error during memory extraction and retention.")
            return []

    async def check_for_conflict(self, user_message: str, memories_context: str) -> Optional[dict]:
        """
        Check if the user's latest message contradicts any recalled past memories.
        """
        if not self.groq.client:
            # Mock mode check for conflicts (e.g. if user budget contradicts John's $30,000 pending)
            msg_lower = user_message.lower()
            
            # If user mentions another team or contact, do not trigger conflict
            other_entities = ["alice", "bob", "different team", "another team", "other team", "team b", "team beta"]
            if any(e in msg_lower for e in other_entities):
                return None
                
            if "budget" in msg_lower:
                import re
                numbers = re.findall(r'\b\d+(?:,\d+)?\b', user_message)
                for num in numbers:
                    val_str = num.replace(",", "")
                    try:
                        val = int(val_str)
                        if val != 30000 and val != 30:
                            return {
                                "has_conflict": True,
                                "conflict_details": f"The user mentioned a budget of ${num}, which contradicts a past memory stating that John's budget approval is pending at $30,000.",
                                "original_memory": "John promised API documentation. Budget approval is pending at $30,000."
                            }
                    except ValueError:
                        continue
            return None

        prompt = f"""You are a precise meeting contradiction auditor.
Analyze the User's Latest Message against the list of retrieved memories from past meetings/conversations.
Determine if the User's Latest Message contains a contradiction or conflict with any of the past memories.

A contradiction or conflict ONLY occurs if the User's Latest Message directly contradicts a fact/decision/promise/date/budget about the SAME contact, the SAME project, or the SAME meeting.
If the User's Latest Message refers to a DIFFERENT team, a DIFFERENT contact, or a DIFFERENT meeting/project than the retrieved memory, it is NOT a contradiction or conflict (e.g. if John's budget is $30,000, and the user says Alice's budget is $50,000, or a new team's project cost is $50,000, this is NOT a contradiction).

Past Memories:
{memories_context}

User's Latest Message:
"{user_message}"

If there is a conflict/contradiction:
Output a JSON object with:
- "has_conflict": true
- "conflict_details": A concise warning description explaining the contradiction (e.g., "The user mentioned a budget of $50,000, but a past memory from June 10 indicates the budget cap is $30,000.")
- "original_memory": The specific memory that was contradicted.

If there is NO conflict/contradiction:
Output exactly:
{{"has_conflict": false}}

Return ONLY the raw JSON object, no markdown wrappers (do NOT wrap in ```json)."""

        messages = [
            {"role": "system", "content": "You are a precise JSON auditor. Output raw JSON object only."},
            {"role": "user", "content": prompt}
        ]

        try:
            response = await self.groq.chat_completion(messages)
            clean_text = response.strip()
            if clean_text.startswith("```"):
                lines = clean_text.splitlines()
                if lines[0].startswith("```"):
                    lines = lines[1:]
                if lines[-1].startswith("```"):
                    lines = lines[:-1]
                clean_text = "\n".join(lines).strip()
            
            data = json.loads(clean_text)
            if data.get("has_conflict"):
                return data
            return None
        except Exception as e:
            logger.error(f"Error in conflict detection: {e}")
            return None

