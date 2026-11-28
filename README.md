# Speak-to-Study

Voice-first revision and viva practice companion built for Indian college students. Ask questions aloud or type/select topics, listen to grounded explanations read aloud, and practice viva follow-up questions with zero required API keys.

## Features

- **Hands-Free Voice Input & Speech Output:** Uses browser Web Speech API (`SpeechRecognition` and `speechSynthesis`, defaulting to `en-IN`) with text fallback and quick topic chips.
- **Grounded Notes Retrieval & Viva Mode:** Matches spoken/typed queries against pre-loaded CS syllabus notes (`data/sample-notes.json`) or custom notes pasted in the UI, with optional viva follow-up prompts.
- **Zero-Key Local Mode:** Runs out of the box with no API keys or `.env` file required (`OPTIONAL_LLM_API_KEY` in `.env.example` is optional).

## Quick Start with Docker

```bash
docker compose up --build
```
