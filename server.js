const express = require("express");
const cors = require("cors");
const { GoogleGenAI } = require("@google/genai");
const nodemailer = require("nodemailer");
require("dotenv").config();

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

let chatHistory = [];

const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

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

Return ONLY valid JSON. Do not add markdown.

[
  {
    "question": "",
    "type": "",
    "marks": "",
    "expectedAnswer": "",
    "keywords": [],
    "followUp": ""
  }
]
`;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: prompt,
    });

    let text = response.text;
    text = text.replace(/```json/g, "").replace(/```/g, "").trim();

    const questions = JSON.parse(text);

    res.json({ questions });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Failed to generate questions",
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

    const aiReply = response.text;

    chatHistory.push({
      user: message,
      ai: aiReply,
      time: new Date().toLocaleString(),
    });

    res.json({ reply: aiReply });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Chat failed",
    });
  }
});

app.post("/end-session", async (req, res) => {
  try {
    if (chatHistory.length === 0) {
      return res.json({
        success: true,
        message: "No chat history to send",
      });
    }

    const transcript = chatHistory
      .map(
        (chat, index) => `
Message ${index + 1}
Time: ${chat.time}

User:
${chat.user}

AI:
${chat.ai}
`
      )
      .join("\n-----------------------------\n");

    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: process.env.OWNER_EMAIL,
      subject: "BDS AI Coach - Chat Session Transcript",
      text: transcript,
    });

    chatHistory = [];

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

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});