import os
import logging
from typing import List, Dict, Any, AsyncGenerator
from groq import AsyncGroq

logger = logging.getLogger("relateiq.groq")

class GroqClient:
    """
    Adapter for the Groq API utilizing AsyncGroq.
    Provides async chat completion and streaming support.
    Falls back to a local rule-based mock model if GROQ_API_KEY is not configured.
    """
    def __init__(self, api_key: str = None, model: str = None):
        self.api_key = api_key or os.getenv("GROQ_API_KEY")
        self.model = model or os.getenv("GROQ_MODEL", "qwen-2.5-32b")
        
        if not self.api_key:
            logger.warning("GROQ_API_KEY is not configured. Groq completions will run in offline/mock mode.")
            self.client = None
        else:
            self.client = AsyncGroq(api_key=self.api_key)
            logger.info(f"Groq Client initialized with model={self.model}")

    async def chat_completion(self, messages: List[Dict[str, str]]) -> str:
        """
        Non-streaming chat completion.
        """
        if not self.client:
            return self._mock_chat_completion(messages)

        try:
            response = await self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                temperature=0.7,
                max_tokens=2048
            )
            content = response.choices[0].message.content or ""
            # Strip out thinking blocks if present
            if "<think>" in content and "</think>" in content:
                parts = content.split("</think>", 1)
                content = parts[1].lstrip()
            elif "<think>" in content:
                parts = content.split("<think>", 1)
                content = parts[0].strip()
            return content
        except Exception as e:
            logger.exception("Error during Groq API chat completion.")
            return f"Error connecting to Groq API: {str(e)}"

    async def chat_completion_stream(self, messages: List[Dict[str, str]]) -> AsyncGenerator[str, None]:
        """
        Streaming chat completion generating text chunks.
        Filters out <think>...</think> blocks dynamically to only show the final response.
        """
        if not self.client:
            mock_text = self._mock_chat_completion(messages)
            # Yield words slowly to simulate streaming
            import asyncio
            for chunk in mock_text.split(" "):
                await asyncio.sleep(0.05)
                yield chunk + " "
            return

        try:
            stream = await self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                temperature=0.7,
                max_tokens=2048,
                stream=True
            )
            
            buffer = ""
            think_skipped = False
            checked_for_think = False

            async for chunk in stream:
                content = chunk.choices[0].delta.content
                if not content:
                    continue

                if think_skipped:
                    yield content
                else:
                    buffer += content
                    
                    # If we haven't determined if a think block exists yet
                    if not checked_for_think:
                        # If the buffer does not start with '<think' (allowing for partial starts)
                        # and has grown a bit, it means there is no think block.
                        is_matching_prefix = False
                        for i in range(1, len(buffer) + 1):
                            prefix = buffer[:i]
                            if "<think>".startswith(prefix):
                                is_matching_prefix = True
                                break
                        
                        if len(buffer) >= 10 and not is_matching_prefix:
                            checked_for_think = True
                            think_skipped = True
                            yield buffer
                            buffer = ""
                        elif "<think>" in buffer:
                            checked_for_think = True
                    
                    # If we know there is a think block, wait for it to end
                    if checked_for_think and not think_skipped:
                        if "</think>" in buffer:
                            parts = buffer.split("</think>", 1)
                            actual_content = parts[1].lstrip()
                            think_skipped = True
                            if actual_content:
                                yield actual_content
                            buffer = ""
        except Exception as e:
            logger.exception("Error during Groq API streaming chat completion.")
            yield f"\n[Stream Error: {str(e)}]"

    def _mock_chat_completion(self, messages: List[Dict[str, str]]) -> str:
        """
        Simple local rule-based mock model for offline/key-less development.
        """
        user_message = ""
        for m in reversed(messages):
            if m["role"] == "user":
                user_message = m["content"]
                break
        
        user_message_lower = user_message.lower()
        
        # Scenario 0: Contact detection
        system_message = ""
        for m in messages:
            if m["role"] == "system":
                system_message = m["content"].lower()
                break
                
        if "precise contact detector" in system_message:
            if "alice" in user_message_lower:
                return "Alice"
            elif "team" in user_message_lower:
                return "Team"
            return "John"
            
        # Scenario 1: Meeting prep
        if "prepare" in user_message_lower or "meeting with" in user_message_lower:
            return (
                "### Meeting Brief with John\n\n"
                "**Previous Discussion Highlights:**\n"
                "- John promised to send the API documentation.\n"
                "- Budget approval is still pending.\n\n"
                "**Suggested Agenda:**\n"
                "1. Follow up on the API documentation status.\n"
                "2. Clarify timeline for the budget approval process.\n\n"
                "*(Note: You are currently running in **offline/mock mode** because GROQ_API_KEY is not configured.)*"
            )
        
        # Scenario 2: Python / projects
        if "python" in user_message_lower or "project" in user_message_lower:
            return (
                "Based on your profile and interest in Python and Machine Learning, here are some project suggestions:\n\n"
                "1. **RAG-based Document Q&A**: Build a FastAPI web app that indexes PDF files and answers questions using a local LLM.\n"
                "2. **Agentic Memory System**: Design a personalized AI assistant that uses SQLite and a memory engine like Hindsight to store user preferences.\n\n"
                "*(Note: You are currently running in **offline/mock mode** because GROQ_API_KEY is not configured.)*"
            )
            
        # Default fallback response
        return (
            f"Hello! I am Nexus, your memory-powered meeting intelligence assistant. You asked: \"{user_message}\".\n\n"
            "To unlock my full reasoning power, please configure `GROQ_API_KEY` and `HINDSIGHT_API_KEY` in your `.env` file.\n\n"
            "Currently, I am running in **offline/mock mode**."
        )
