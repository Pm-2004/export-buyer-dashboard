const { GoogleGenAI } = require('@google/genai');

function getClient() {
  if (!process.env.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is missing in .env');
  }
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

async function classifyLeads(leads) {
  if (!leads || leads.length === 0) return [];

  const ai = getClient();
  const payload = leads.map((l) => ({
    id: l.id,
    company_name: l.company_name,
    email: l.email || '',
    website: l.website || '',
    location: l.location || '',
    product_category: l.product_category || ''
  }));

  const prompt = `You are a B2B export lead analyst for an Indian exporter of home decor, singing bowls, and artisan goods.
Classify each lead below into one of:
- "B2B_BUYER" (showrooms, wholesalers, importers, retailers, wellness/yoga studios, gift shops, distributors)
- "INDIVIDUAL" (personal Gmail/Yahoo/Outlook accounts with no business context or individual consumers)
- "IRRELEVANT" (unrelated industries, spam, or invalid/placeholder entries)

Return ONLY a JSON array matching each input "id":
[
  {
    "id": 1,
    "classification": "B2B_BUYER",
    "buyer_type": "Showroom",
    "reason": "Short 5-12 word reason"
  }
]

Leads:
${JSON.stringify(payload, null, 2)}`;

const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: prompt,
    config: {
      responseMimeType: 'application/json'
    }
  });

  const rawText = (response.text || '[]').replace(/```json|```/gi, '').trim();
  const parsed = JSON.parse(rawText);
  return Array.isArray(parsed) ? parsed : [];
}

module.exports = { classifyLeads };