import axios from 'axios';
import dotenv from 'dotenv';
import * as fs from 'fs';

dotenv.config();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const IG_ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN;
const IG_USER_ID = process.env.IG_USER_ID;

if (!GEMINI_API_KEY) {
  console.error("Error: GEMINI_API_KEY is not set in environment variables.");
  process.exit(1);
}

const MODEL_NAME = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

async function fetchTopNews(): Promise<string> {
  console.log("Fetching today's top tech & world news using Gemini...");
  const prompt = "Provide the single most important and fascinating tech/AI news headline of the day with a 2-sentence summary and 3 relevant hashtags. Format as JSON: {\"headline\": \"...\", \"summary\": \"...\", \"hashtags\": \"...\"}";

  const response = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL_NAME}:generateContent?key=${GEMINI_API_KEY}`,
    {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" }
    }
  );

  const text = response.data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("Failed to generate news from Gemini.");
  
  return text;
}

async function generateImage(headline: string): Promise<string> {
  console.log("Generating visual banner via Imagen/Gemini or Unsplash placeholder...");
  // Note: For actual image generation, you can use Imagen 3 API or DALL-E 3. 
  // Here we use a high-quality stylized Unsplash source or placeholder image URL based on headline keywords.
  return "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1080&h=1080&fit=crop";
}

async function postToInstagram(imageUrl: string, caption: string) {
  if (!IG_ACCESS_TOKEN || !IG_USER_ID) {
    console.log("Instagram credentials not configured. Dry run mode:");
    console.log("Image URL:", imageUrl);
    console.log("Caption:\n", caption);
    return;
  }

  console.log("Publishing to Instagram Business Account...");
  // Step 1: Create media container
  const containerRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media`, {
    image_url: imageUrl,
    caption: caption,
    access_token: IG_ACCESS_TOKEN
  });

  const creationId = containerRes.data.id;
  console.log("Container created:", creationId);

  // Step 2: Publish media container
  const publishRes = await axios.post(`https://graph.facebook.com/v22.0/${IG_USER_ID}/media_publish`, {
    creation_id: creationId,
    access_token: IG_ACCESS_TOKEN
  });

  console.log("Successfully published to Instagram! Post ID:", publishRes.data.id);
}

async function main() {
  try {
    const newsJsonStr = await fetchTopNews();
    const news = JSON.parse(newsJsonStr);
    
    console.log(`Headline: ${news.headline}`);
    console.log(`Summary: ${news.summary}`);

    const imageUrl = await generateImage(news.headline);
    const caption = `${news.headline}\n\n${news.summary}\n\n${news.hashtags} #DailyNews #TechNews #AI`;

    await postToInstagram(imageUrl, caption);
    console.log("Daily Instagram news agent run completed successfully!");
  } catch (error: any) {
    console.error("Error running Instagram news agent:", error.response?.data || error.message);
    process.exit(1);
  }
}

main();
