import asyncio
import os
import json
import sys
from dotenv import load_dotenv

sys.path.append(os.path.dirname(os.path.abspath(__file__)))
load_dotenv()

from app.memory.hindsight_client import HindsightRESTClient

async def print_all():
    hindsight = HindsightRESTClient()
    # Use a broad query that covers all category types and general facts
    broad_query = "meeting contact promise action_item decision fact summary user note commitment"
    print(f"Calling recall with query: '{broad_query}'")
    results = await hindsight.recall(broad_query, limit=100)
    print(f"Total recalled: {len(results)}")
    for idx, r in enumerate(results):
        meta = r.get("metadata") or {}
        print(f"[{idx}] ID: {r.get('id')} | Type: {r.get('type')} | Metadata Type: {meta.get('type')} | Text: {r.get('text')}")

if __name__ == "__main__":
    asyncio.run(print_all())
