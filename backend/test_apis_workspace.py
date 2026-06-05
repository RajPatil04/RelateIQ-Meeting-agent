import asyncio
import os
import sys
from dotenv import load_dotenv

# Add current directory to path so we can import app modules
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

load_dotenv()

from app.memory.hindsight_client import HindsightRESTClient
from app.agents.groq_client import GroqClient

async def test_apis():
    print("=== RelateIQ Connection Diagnostic ===")
    print(f"GROQ_API_KEY configured: {bool(os.getenv('GROQ_API_KEY'))}")
    print(f"HINDSIGHT_API_KEY configured: {bool(os.getenv('HINDSIGHT_API_KEY'))}")
    print(f"HINDSIGHT_PROJECT_ID: {os.getenv('HINDSIGHT_PROJECT_ID')}")
    print(f"HINDSIGHT_BASE_URL: {os.getenv('HINDSIGHT_BASE_URL')}")
    
    # 1. Test Groq
    print("\n1. Testing Groq Connection...")
    groq = GroqClient()
    if groq.client is None:
        print("-> Running in mock mode (no API key).")
    else:
        try:
            res = await groq.chat_completion([{"role": "user", "content": "Hello! Confirm you are responding in 1 sentence."}])
            print(f"-> Success! Groq response: {res.strip()}")
        except Exception as e:
            print(f"-> Failed! Groq error: {e}")
            
    # 2. Test Hindsight
    print("\n2. Testing Hindsight Connection...")
    hindsight = HindsightRESTClient()
    if not hindsight.api_key:
        print("-> Running in mock mode (no API key).")
    else:
        try:
            print("-> Attempting retain...")
            retain_res = await hindsight.retain("Diagnostic run: User prefers TypeScript", category="User Preferences")
            print(f"-> Retain Success! Response ID: {retain_res.get('id')}")
            
            print("-> Attempting recall...")
            recall_res = await hindsight.recall("What language does the user prefer?")
            print(f"-> Recall Success! Matches found: {len(recall_res)}")
            for idx, r in enumerate(recall_res):
                print(f"   [{idx}] text='{r.get('text')}' type='{r.get('type')}'")
        except Exception as e:
            print(f"-> Failed! Hindsight error: {e}")

if __name__ == "__main__":
    asyncio.run(test_apis())
