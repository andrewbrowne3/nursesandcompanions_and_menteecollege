import os
import sys
import logging

import uvicorn

from .faq_loader import load_faq_collection, get_all_programs
from .rest_server import create_app

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("mentee_agent.main")


class _EmptyCollection:
    def count(self):
        return 0

    def query(self, **kwargs):
        return {"documents": [[]], "metadatas": [[]], "distances": [[]]}


def run():
    anthropic_api_key = os.environ.get("ANTHROPIC_API_KEY", "")
    openai_api_key = os.environ.get("OPENAI_API_KEY", "")  # used only for FAQ embeddings
    request_api_key = os.environ.get("MENTEE_AGENT_API_KEY", "")
    port = int(os.environ.get("MENTEE_AGENT_PORT", "5010"))
    model = os.environ.get("MENTEE_AGENT_MODEL", "claude-haiku-5-5")
    force_rebuild = os.environ.get("REBUILD_EMBEDDINGS", "").lower() == "true"

    if not anthropic_api_key:
        logger.error("No ANTHROPIC_API_KEY set. Export it or add to .env")
        sys.exit(1)

    # Load FAQ embeddings into ChromaDB
    logger.info("Loading FAQ embeddings...")
    try:
        faq_collection = load_faq_collection(openai_api_key, force_rebuild=force_rebuild)
    except Exception as e:
        # Keep the chat (and lead capture) up even if embeddings can't be built,
        # e.g. OpenAI out of credits. FAQ lookups just return nothing.
        logger.error(f"FAQ embeddings unavailable, starting without them: {e}")
        faq_collection = _EmptyCollection()
    programs = get_all_programs()
    logger.info(f"Loaded {faq_collection.count()} FAQ chunks for {len(programs)} programs")

    # Create and run FastAPI app
    app = create_app(
        faq_collection=faq_collection,
        programs=programs,
        request_api_key=request_api_key,
        llm_api_key=anthropic_api_key,
        model=model,
    )

    print(f"Mentee College FAQ Agent running on port {port}")
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    run()
