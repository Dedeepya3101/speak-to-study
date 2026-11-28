const micBtn = document.getElementById("micBtn");
const stopBtn = document.getElementById("stopBtn");
const askBtn = document.getElementById("askBtn");
const textQuery = document.getElementById("textQuery");
const micStatus = document.getElementById("micStatus");
const modeBanner = document.getElementById("modeBanner");
const matchedTag = document.getElementById("matchedTag");
const answerBox = document.getElementById("answerBox");
const vivaBox = document.getElementById("vivaBox");
const vivaText = document.getElementById("vivaText");
const vivaToggle = document.getElementById("vivaToggle");
const customNotes = document.getElementById("customNotes");

const pdfInput = document.getElementById("pdfInput");
const uploadPdfBtn = document.getElementById("uploadPdfBtn");
const driveUrlInput = document.getElementById("driveUrlInput");
const importDriveBtn = document.getElementById("importDriveBtn");
const importStatus = document.getElementById("importStatus");

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let isListening = false;

async function loadStatus() {
  try {
    const res = await fetch("/api/status");
    const data = await res.json();
    modeBanner.textContent = data.message;
  } catch (err) {
    modeBanner.textContent = "Local offline mode active";
  }
}

function speakAloud(text) {
  if (!("speechSynthesis" in window)) {
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-IN";
  utterance.rate = 0.98;
  window.speechSynthesis.speak(utterance);
}

uploadPdfBtn.addEventListener("click", async () => {
  const file = pdfInput.files[0];
  if (!file) {
    importStatus.style.color = "#b91c1c";
    importStatus.textContent = "Choose a PDF file first.";
    return;
  }

  importStatus.style.color = "#374151";
  importStatus.textContent = "Extracting text from PDF...";

  const formData = new FormData();
  formData.append("pdfFile", file);

  try {
    const res = await fetch("/api/import-pdf", {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!data.ok) {
      importStatus.style.color = "#b91c1c";
      importStatus.textContent = data.error;
      return;
    }
    customNotes.value = data.text;
    importStatus.style.color = "#065f46";
    importStatus.textContent = `Loaded notes from ${data.source}. Ready for voice questions!`;
  } catch (err) {
    importStatus.style.color = "#b91c1c";
    importStatus.textContent = "Error uploading PDF.";
  }
});

importDriveBtn.addEventListener("click", async () => {
  const url = driveUrlInput.value.trim();
  if (!url) {
    importStatus.style.color = "#b91c1c";
    importStatus.textContent =
      "Paste a public Google Drive or Google Docs link first.";
    return;
  }

  importStatus.style.color = "#374151";
  importStatus.textContent = "Fetching notes from Google Drive...";

  try {
    const res = await fetch("/api/import-drive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (!data.ok) {
      importStatus.style.color = "#b91c1c";
      importStatus.textContent = data.error;
      return;
    }
    customNotes.value = data.text;
    importStatus.style.color = "#065f46";
    importStatus.textContent =
      "Loaded notes from Google Drive link. Ready for voice questions!";
  } catch (err) {
    importStatus.style.color = "#b91c1c";
    importStatus.textContent = "Failed to fetch Google Drive link.";
  }
});

async function submitStudyQuery(query) {
  const trimmed = (query || "").trim();
  micStatus.textContent = `Processing: "${trimmed || "empty query"}"...`;

  try {
    const res = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: trimmed,
        customNotes: customNotes.value,
        mode: vivaToggle.checked ? "viva" : "explain",
      }),
    });

    const data = await res.json();

    if (data.ok) {
      matchedTag.textContent = `${data.subject} — ${data.topic}`;
      answerBox.textContent = data.displayText;

      if (vivaToggle.checked && data.vivaQuestion) {
        vivaBox.classList.remove("hidden");
        vivaText.textContent = data.vivaQuestion;
      } else {
        vivaBox.classList.add("hidden");
      }
    } else {
      matchedTag.textContent = "Clarification / Fallback";
      answerBox.textContent = data.displayText;
      vivaBox.classList.add("hidden");
    }

    micStatus.textContent =
      "Done. Click 'Start Speaking' to ask another question.";
    speakAloud(data.spokenText);
  } catch (err) {
    micStatus.textContent = "Server error while answering query.";
  }
}

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "en-IN";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;

  recognition.onstart = () => {
    isListening = true;
    window.speechSynthesis.cancel();
    micBtn.textContent = "Listening... (Click to Stop)";
    micBtn.classList.add("listening");
    micStatus.textContent =
      "Listening now — speak your topic or viva question...";
  };

  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    textQuery.value = transcript;
    submitStudyQuery(transcript);
  };

  recognition.onerror = (event) => {
    micStatus.textContent = `Mic notice (${event.error}). You can speak again or use the input box below.`;
  };

  recognition.onend = () => {
    isListening = false;
    micBtn.textContent = "Start Speaking";
    micBtn.classList.remove("listening");
  };
} else {
  micBtn.disabled = true;
  micBtn.textContent = "Mic Unsupported in Browser";
  micStatus.textContent =
    "SpeechRecognition is unavailable in this browser. Use the input box or topic buttons below.";
}

micBtn.addEventListener("click", () => {
  if (!recognition) return;
  if (isListening) {
    recognition.stop();
  } else {
    recognition.start();
  }
});

stopBtn.addEventListener("click", () => {
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  if (recognition && isListening) {
    recognition.stop();
  }
  micStatus.textContent = "Audio stopped.";
});

askBtn.addEventListener("click", () => {
  submitStudyQuery(textQuery.value);
});

textQuery.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    submitStudyQuery(textQuery.value);
  }
});

document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    const q = chip.getAttribute("data-q");
    textQuery.value = q;
    submitStudyQuery(q);
  });
});

loadStatus();
