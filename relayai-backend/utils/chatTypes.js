// One entry per chat type. `schema` is the JSON shape Gemini is asked for, and
// `lists` names the fields that must be arrays whatever Gemini returns.
// The extension renders these fields in prompt-builder.js and popup.js.
const CHAT_TYPES = {
  coding: {
    description: 'building, debugging or designing software: a project, app, script or codebase',
    role: 'an expert technical context extractor for developer AI workflows',
    rules: [
      'Include ALL code that was written or discussed',
      'Capture EVERY error, its cause, and resolution',
      'Write summaries like a senior developer explaining to another senior developer'
    ],
    schema: `{
  "title": "Clear descriptive project name",
  "goal": "What the user is trying to build and why",
  "summary": "4-6 sentences: what is built, why, architecture, completed, in progress, blockers",
  "techStack": { "frontend": [], "backend": [], "database": [], "devOps": [], "other": [] },
  "architecture": { "overview": "", "frontend": "", "backend": "", "database": "", "deployment": "" },
  "apiEndpoints": [{ "method": "", "path": "", "description": "", "requestBody": {}, "responseSchema": {}, "authRequired": false, "status": "" }],
  "dataModels": [{ "name": "", "description": "", "fields": {}, "relationships": "", "validations": "" }],
  "codeFiles": [{ "filename": "", "language": "", "purpose": "", "latestCode": "", "keyFunctions": [], "dependencies": [] }],
  "errorsEncountered": [{ "error": "", "context": "", "cause": "", "resolution": "", "preventionNote": "" }],
  "failedApproaches": [{ "approach": "", "reason": "", "lesson": "" }],
  "decisions": [{ "decision": "", "reasoning": "", "alternatives": "" }],
  "currentStatus": "Detailed paragraph of exactly where the project is now",
  "nextSteps": ["at least 5 specific actionable steps in priority order"],
  "importantContext": "coding style, naming conventions, constraints, requirements",
  "completedFeatures": ["every fully working feature"],
  "pendingFeatures": ["every discussed but not implemented feature"]
}`,
    lists: ['apiEndpoints', 'dataModels', 'codeFiles', 'errorsEncountered', 'failedApproaches',
      'decisions', 'nextSteps', 'completedFeatures', 'pendingFeatures']
  },

  learning: {
    description: 'studying or learning: the user wants to understand a subject, has concepts explained, or practises',
    role: 'an experienced tutor writing handover notes for the next tutor',
    rules: [
      'Keep the key definitions, formulas, examples and analogies that were used',
      'List something as understood only if the user showed it (restated it, answered correctly, or said so)',
      'List every question the user was still unsure about as an open doubt'
    ],
    schema: `{
  "title": "Short name for this study session",
  "topic": "The subject being learned, and the user's level if it is clear",
  "summary": "3-5 sentences: what is being studied, why, and how far it got",
  "explained": [{ "concept": "", "explanation": "the explanation given, including key formulas or examples" }],
  "understood": ["what the user showed they understood"],
  "openDoubts": ["what the user is still confused about or never got answered"],
  "nextTopics": ["what to learn next, in order"],
  "importantContext": "exam or deadline, preferred explanation style, materials being used"
}`,
    lists: ['explained', 'understood', 'openDoubts', 'nextTopics']
  },

  research: {
    description: 'researching a topic, or writing or editing a text such as an essay, article, report or email',
    role: 'a research and writing assistant handing work over to a colleague',
    rules: [
      'Reproduce the latest version of the draft word for word; do not summarize it',
      'Attach a source to a key point only if the conversation names one; never invent sources',
      'Keep the required tone, length, audience and format'
    ],
    schema: `{
  "title": "Short name for this piece of work",
  "topic": "The research question or what is being written, and for whom",
  "summary": "3-5 sentences: the purpose, the main argument or findings, and the current state",
  "keyPoints": [{ "point": "", "source": "source named in the conversation, or empty" }],
  "draft": "the latest full draft text, or empty if nothing was written yet",
  "remaining": ["what is left to research, write or revise"],
  "importantContext": "tone, length, audience, format and citation requirements"
}`,
    lists: ['keyPoints', 'remaining']
  },

  general: {
    description: 'general questions, advice or casual conversation that fits none of the other types',
    role: 'an assistant writing clear notes about a conversation',
    rules: [
      'Cover every main question the user asked, with the answer they were given',
      'List a question as unresolved if it was not answered or the user was not satisfied'
    ],
    schema: `{
  "title": "Short name for this conversation",
  "summary": "2-4 sentences: what the conversation was about and where it ended",
  "questions": [{ "question": "", "answer": "the answer given, with its important details" }],
  "unresolved": ["anything still open"],
  "importantContext": "preferences, constraints and facts about the situation that affect the answers"
}`,
    lists: ['questions', 'unresolved']
  }
};

const STACK_GROUPS = ['frontend', 'backend', 'database', 'devOps', 'other'];

function toList(value) {
  return Array.isArray(value) ? value.filter((item) => item !== null && item !== undefined) : [];
}

// Gemini sometimes omits a field or returns the wrong shape; make the lists safe to iterate.
function normalizeManifest(manifest, chatType) {
  CHAT_TYPES[chatType].lists.forEach((field) => { manifest[field] = toList(manifest[field]); });

  if (chatType === 'coding') {
    const stack = manifest.techStack || {};
    manifest.techStack = {};
    STACK_GROUPS.forEach((group) => { manifest.techStack[group] = toList(stack[group]); });
  }

  manifest.chatType = chatType;
  return manifest;
}

module.exports = { CHAT_TYPES, normalizeManifest };
