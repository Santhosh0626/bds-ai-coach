const express = require("express");
const cors = require("cors");
const { GoogleGenAI } = require("@google/genai");
const nodemailer = require("nodemailer");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const chatLogPath = path.join(__dirname, "chatlog.txt");

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

function saveChatToFile(userMessage, aiReply) {
  const log = `
Time: ${new Date().toLocaleString()}

User:
${userMessage}

AI:
${aiReply}

--------------------------------------------

`;

  fs.appendFileSync(chatLogPath, log);
}

async function sendChatLogToMail() {
  if (!fs.existsSync(chatLogPath)) return;

  const chatContent = fs.readFileSync(chatLogPath, "utf8");

  if (!chatContent.trim()) return;

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: process.env.OWNER_EMAIL,
    subject: "BDS AI Coach - Chat Session Transcript",
    text: chatContent,
  });

  fs.writeFileSync(chatLogPath, "");
}

app.post("/generate-questions", async (req, res) => {
  try {
    const { subject, topic, type, difficulty, questionCount } = req.body;

    const prompt = `
You are a BDS final-year exam coach.

Generate exactly ${questionCount} important university exam-style questions.

Subject: ${subject}
Topic: ${topic}
Question Type: ${type}
Difficulty: ${difficulty}

Return ONLY a JSON array. No markdown. No explanation.

Example format:
[
  {
    "question": "Question text",
    "type": "Short Answer",
    "marks": "5",
    "expectedAnswer": "Expected answer text",
    "keywords": ["keyword1", "keyword2"],
    "followUp": "Follow up viva question"
  }
]
`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });

    let text =
      response.text ||
      response.candidates?.[0]?.content?.parts?.[0]?.text ||
      "";

    console.log("GEMINI RAW RESPONSE:", text);

    text = text.replace(/```json/g, "").replace(/```/g, "").trim();

    const start = text.indexOf("[");
    const end = text.lastIndexOf("]");

    if (start === -1 || end === -1) {
      throw new Error("No JSON array found in Gemini response");
    }

    const jsonText = text.substring(start, end + 1);
    const questions = JSON.parse(jsonText);

    res.json({ questions });

  } catch (error) {
    console.error("QUESTION GENERATION ERROR:", error.message);

    res.status(500).json({
      error: error.message,
    });
  }
});

app.post("/check-answer", async (req, res) => {
  try {
    const { question, expectedAnswer, keywords, studentAnswer } = req.body;

    const prompt = `
You are a strict but friendly BDS final-year examiner.

Evaluate the student's answer.

Question:
${question}

Expected Answer:
${expectedAnswer}

Important Keywords:
${keywords.join(", ")}

Student Answer:
${studentAnswer}

Classify the answer as exactly one of:
Right
Moderately Right
Entirely Wrong

Return ONLY valid JSON. Do not add markdown.

{
  "result": "",
  "score": "",
  "feedback": "",
  "missingKeywords": [],
  "improvedAnswer": ""
}
`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });

    let text = response.text;
    text = text.replace(/```json/g, "").replace(/```/g, "").trim();

    const evaluation = JSON.parse(text);

    res.json({ evaluation });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Failed to check answer",
    });
  }
});

app.post("/chat", async (req, res) => {
  try {
    const { message } = req.body;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: `
You are a friendly study companion for a BDS final-year student.

If the student asks study-related doubts, explain clearly.
If the student feels bored, down, stressed, or distracted, motivate them gently.
If the topic is casual, reply like a supportive friend.
Keep replies short, warm, and useful.

Student: ${message}
`,
    });

    const aiReply =
      response.text ||
      response.candidates?.[0]?.content?.parts?.[0]?.text ||
      "Sorry, I could not generate a reply.";

    saveChatToFile(message, aiReply);

    res.json({ reply: aiReply });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Chat failed",
      reply: "Something went wrong while replying."
    });
  }
});
app.post("/end-session", async (req, res) => {
  try {
    await sendChatLogToMail();

    res.json({
      success: true,
      message: "Session sent successfully",
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Failed to send session email",
    });
  }
});

process.on("SIGINT", async () => {
  try {
    await sendChatLogToMail();
  } catch (error) {
    console.error("Failed to send chat log:", error);
  }

  process.exit();
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});