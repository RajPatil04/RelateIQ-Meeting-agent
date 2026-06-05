import httpx
import os
import logging
from datetime import datetime
from typing import List, Dict, Any, Optional

logger = logging.getLogger("relateiq.hindsight")

class HindsightRESTClient:
    """
    Direct HTTP REST client for the Hindsight Memory Service (vectorize.io).
    Falls back to a local in-memory store if API keys are not provided, allowing
    seamless offline development and testing.
    """
    def __init__(self, base_url: str = None, api_key: str = None, default_bank_id: str = "relateiq-bank"):
        self.base_url = (base_url or os.getenv("HINDSIGHT_BASE_URL", "https://api.hindsight.vectorize.io")).rstrip("/")
        self.api_key = api_key or os.getenv("HINDSIGHT_API_KEY")
        self.default_bank_id = default_bank_id or os.getenv("HINDSIGHT_PROJECT_ID", "relateiq-bank")
        
        # Local mock storage for offline / key-less runs
        self._mock_memories: Dict[str, List[Dict[str, Any]]] = {}
        
        if not self.api_key:
            logger.warning("HINDSIGHT_API_KEY is not configured. Running in offline/mock mode.")
        else:
            logger.info(f"Hindsight client initialized with base_url={self.base_url}")

    def _get_headers(self) -> Dict[str, str]:
        headers = {
            "Content-Type": "application/json"
        }
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        return headers

    async def retain(
        self, 
        content: str, 
        bank_id: Optional[str] = None, 
        category: str = "Fact", 
        source: str = "chat",
        timestamp: Optional[str] = None,
        contact: Optional[str] = None,
        meeting: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Store a new memory fact in Hindsight.
        """
        bank_id = bank_id or self.default_bank_id
        timestamp = timestamp or datetime.utcnow().isoformat()
        
        if not self.api_key:
            # Mock implementation
            import uuid
            memory_id = str(uuid.uuid4())
            memory_data = {
                "id": memory_id,
                "text": content,
                "type": "world",
                "metadata": {
                    "type": category,
                    "source": source,
                    "retained_at": timestamp,
                    "contact": contact or "",
                    "meeting": meeting or ""
                },
                "mentioned_at": timestamp,
                "tags": [category.lower().replace(" ", "_")]
            }
            if bank_id not in self._mock_memories:
                self._mock_memories[bank_id] = []
            self._mock_memories[bank_id].append(memory_data)
            logger.debug(f"[Mock Hindsight] Retained: {content} (Category: {category})")
            return memory_data

        url = f"{self.base_url}/v1/default/banks/{bank_id}/memories"
        payload = {
            "items": [
                {
                    "content": content,
                    "timestamp": timestamp,
                    "metadata": {
                        "type": category,
                        "source": source,
                        "contact": contact or "",
                        "meeting": meeting or ""
                    },
                    "tags": [category.lower().replace(" ", "_")]
                }
            ]
        }
        
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(url, headers=self._get_headers(), json=payload)
                if response.status_code in (200, 201):
                    logger.info("Successfully retained memory in Hindsight Cloud.")
                    return response.json()
                else:
                    logger.error(f"Failed to retain memory in Hindsight. Code: {response.status_code}, Body: {response.text}")
                    raise Exception(f"Hindsight API error: {response.text}")
        except Exception as e:
            logger.exception("Error calling Hindsight retain API. Falling back to local store.")
            # Fallback to in-memory mock if API call fails
            return await self._retain_mock(content, bank_id, category, source, timestamp, contact, meeting)

    async def _retain_mock(self, content: str, bank_id: str, category: str, source: str, timestamp: str, contact: Optional[str] = None, meeting: Optional[str] = None) -> Dict[str, Any]:
        import uuid
        memory_id = str(uuid.uuid4())
        memory_data = {
            "id": memory_id,
            "text": content,
            "type": "world",
            "metadata": {
                "type": category,
                "source": source,
                "retained_at": timestamp,
                "contact": contact or "",
                "meeting": meeting or ""
            },
            "mentioned_at": timestamp,
            "tags": [category.lower().replace(" ", "_")]
        }
        if bank_id not in self._mock_memories:
            self._mock_memories[bank_id] = []
        self._mock_memories[bank_id].append(memory_data)
        return memory_data

    async def recall(
        self, 
        query: str, 
        bank_id: Optional[str] = None, 
        limit: int = 10
    ) -> List[Dict[str, Any]]:
        """
        Query relevant memories matching the query string.
        """
        bank_id = bank_id or self.default_bank_id
        
        if not self.api_key:
            # Mock semantic search using simple word matching
            memories = self._mock_memories.get(bank_id, [])
            # Simple keyword overlap heuristic for mock mode
            query_words = set(query.lower().split())
            scored_memories = []
            for mem in memories:
                text_lower = mem["text"].lower()
                # Score based on word match count
                score = sum(1 for word in query_words if word in text_lower)
                if score > 0 or not query_words:
                    scored_memories.append((score, mem))
            
            # Sort by score descending
            scored_memories.sort(key=lambda x: x[0], reverse=True)
            results = [item[1] for item in scored_memories[:limit]]
            logger.debug(f"[Mock Hindsight] Recalled {len(results)} memories for query '{query}'")
            return results

        url = f"{self.base_url}/v1/default/banks/{bank_id}/memories/recall"
        payload = {
            "query": query,
            "limit": limit
        }
        
        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                response = await client.post(url, headers=self._get_headers(), json=payload)
                if response.status_code == 200:
                    data = response.json()
                    # Response can be a list or {"results": [...]}
                    if isinstance(data, list):
                        return data
                    elif isinstance(data, dict) and "results" in data:
                        return data["results"]
                    return []
                else:
                    logger.error(f"Failed to recall memories from Hindsight. Code: {response.status_code}, Body: {response.text}")
                    return []
        except Exception as e:
            logger.exception("Error calling Hindsight recall API. Using mock store.")
            # Fallback to mock search
            return await self._recall_mock(query, bank_id, limit)

    async def _recall_mock(self, query: str, bank_id: str, limit: int) -> List[Dict[str, Any]]:
        memories = self._mock_memories.get(bank_id, [])
        query_words = set(query.lower().split())
        scored_memories = []
        for mem in memories:
            text_lower = mem["text"].lower()
            score = sum(1 for word in query_words if word in text_lower)
            if score > 0 or not query_words:
                scored_memories.append((score, mem))
        scored_memories.sort(key=lambda x: x[0], reverse=True)
        return [item[1] for item in scored_memories[:limit]]

    async def list_memories(
        self, 
        bank_id: Optional[str] = None, 
        limit: int = 100, 
        offset: int = 0
    ) -> List[Dict[str, Any]]:
        """
        List all memories stored in the bank using a broad recall query.
        """
        bank_id = bank_id or self.default_bank_id
        
        if not self.api_key:
            memories = self._mock_memories.get(bank_id, [])
            return memories[offset : offset + limit]

        # Since GET /v1/default/banks/{bank_id}/memories is not allowed,
        # we recall memories using a broad query that matches our categories.
        broad_query = "meeting contact promise action_item decision fact summary user note commitment preference"
        try:
            results = await self.recall(query=broad_query, bank_id=bank_id, limit=limit)
            return results
        except Exception as e:
            logger.exception("Error calling Hindsight list API via recall fallback. Using mock store.")
            memories = self._mock_memories.get(bank_id, [])
            return memories[offset : offset + limit]

