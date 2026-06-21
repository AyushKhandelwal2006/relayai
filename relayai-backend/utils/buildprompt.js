const MAX_CHARS_PER_MESSAGE = 8000;
const MAX_TOTAL_MESSAGES = 100;

function truncateMessage(text, max) {
  if (!text) return "";
  if (text.length <= max) return text;
  return text.slice(0, max) + "... [truncated]";
}

function buildParserPrompt(messages) {
  var msgs = messages;
  if (msgs.length > MAX_TOTAL_MESSAGES) {
    var first = msgs.slice(0, 15);
    var last = msgs.slice(-(MAX_TOTAL_MESSAGES - 15));
    msgs = first.concat([{ role: "system", text: "... [" + (messages.length - MAX_TOTAL_MESSAGES) + " messages omitted] ...", codeBlocks: [] }], last);
  }

  var conversation = msgs.map(function(m) {
    var codeSection = "";
    if (m.codeBlocks && m.codeBlocks.length) {
      codeSection = "\nCODE BLOCKS:\n" + m.codeBlocks.map(function(b) {
        return "```" + b.language + "\n" + truncateMessage(b.code, 6000) + "\n```";
      }).join("\n");
    }
    return "[" + (m.role || "user").toUpperCase() + "]:\n" + truncateMessage(m.text, MAX_CHARS_PER_MESSAGE) + codeSection;
  }).join("\n\n---\n\n");

  var prompt = "You are an expert technical context extractor for developer AI workflows.\n\n" +
    "Your job is to analyze a conversation and produce a COMPREHENSIVE, DETAILED, WELL-STRUCTURED technical manifest.\n\n" +
    "CRITICAL RULES:\n" +
    "- Be THOROUGH — do not summarize too briefly\n" +
    "- Include ALL code that was written or discussed\n" +
    "- Capture EVERY error, its cause, and resolution\n" +
    "- Write summaries like a senior developer explaining to another senior developer\n" +
    "- The receiving AI must be able to FULLY continue the work without any gaps\n\n" +
    "CONVERSATION TO ANALYZE:\n" + conversation + "\n\n" +
    "Return ONLY a valid JSON object with NO markdown, NO backticks, NO explanation.\n\n" +
    "{\n" +
    "  \"projectName\": \"Clear descriptive project name\",\n" +
    "  \"summary\": \"4-6 sentences: what is built, why, architecture, completed, in progress, blockers\",\n" +
    "  \"techStack\": { \"frontend\": [], \"backend\": [], \"database\": [], \"devOps\": [], \"other\": [] },\n" +
    "  \"architecture\": { \"overview\": \"\", \"frontend\": \"\", \"backend\": \"\", \"database\": \"\", \"deployment\": \"\"},\n" +
    "  \"apiEndpoints\": [{ \"method\": \"\", \"path\": \"\", \"description\": \"\", \"requestBody\": {}, \"responseSchema\": {}, \"authRequired\": false, \"status\": \"\"}],\n" +
    "  \"dataModels\": [{ \"name\": \"\", \"description\": \"\", \"fields\": {}, \"relationships\": \"\", \"validations\": \"\"}],\n" +
    "  \"codeFiles\": [{ \"filename\": \"\", \"language\": \"\", \"purpose\": \"\", \"latestCode\": \"\", \"keyFunctions\": [], \"dependencies\": []}],\n" +
    "  \"errorsEncountered\": [{ \"error\": \"\", \"context\": \"\", \"cause\": \"\", \"resolution\": \"\", \"preventionNote\": \"\"}],\n" +
    "  \"failedApproaches\": [{ \"approach\": \"\", \"reason\": \"\", \"lesson\": \"\"}],\n" +
    "  \"decisions\": [{ \"decision\": \"\", \"reasoning\": \"\", \"alternatives\": \"\"}],\n" +
    "  \"currentStatus\": \"Detailed paragraph of exactly where the project is now\",\n" +
    "  \"nextSteps\": [\"at least 5 specific actionable steps in priority order\"],\n" +
    "  \"importantContext\": \"coding style, naming conventions, constraints, requirements\",\n" +
    "  \"completedFeatures\": [\"every fully working feature\"],\n" +
    "  \"pendingFeatures\": [\"every discussed but not implemented feature\"]\n" +
    "}";

  return prompt;
}

module.exports = { buildParserPrompt };