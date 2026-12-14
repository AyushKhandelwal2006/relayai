// Turns a manifest into the prompt that is sent to the target AI.
// Loaded by background.js (importScripts), popup.html and the backend tests.

var PLATFORM_NAMES = {
  chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', copilot: 'Copilot', perplexity: 'Perplexity'
};

function previousAi(manifest) {
  return PLATFORM_NAMES[manifest._meta && manifest._meta.source] || 'AI';
}

// History saved before chat types existed has projectName instead of title.
function manifestTitle(manifest) {
  return manifest.title || manifest.projectName || 'Untitled';
}

function buildPrompt(manifest) {
  if (manifest.chatType === 'learning') return buildLearningPrompt(manifest);
  if (manifest.chatType === 'research') return buildResearchPrompt(manifest);
  if (manifest.chatType === 'general')  return buildGeneralPrompt(manifest);
  return buildCodingPrompt(manifest);
}

function bullets(items) {
  return (items || []).map(function(item) { return '- ' + item; }).join('\n');
}

// sections: [heading, body] pairs; empty ones are left out.
function assemblePrompt(manifest, intro, sections, closing) {
  var body = [['SUMMARY', manifest.summary]].concat(sections, [['IMPORTANT CONTEXT', manifest.importantContext]])
    .filter(function(s) { return s[1]; })
    .map(function(s) { return '## ' + s[0] + '\n' + s[1]; })
    .join('\n\n');

  return '# RelayAI Context Transfer: ' + manifestTitle(manifest) + '\n\n' +
    intro + ' Below is a summary of my previous ' + previousAi(manifest) +
    ' session. Please read it fully before responding.\n\n' +
    body + '\n\n---\n\n' + closing;
}

function buildLearningPrompt(manifest) {
  return assemblePrompt(manifest, 'I am continuing a study session.', [
    ['TOPIC', manifest.topic],
    ['WHAT WAS EXPLAINED', bullets((manifest.explained || []).map(function(e) {
      return e.concept + ': ' + e.explanation;
    }))],
    ['WHAT I UNDERSTOOD', bullets(manifest.understood)],
    ['OPEN DOUBTS', bullets(manifest.openDoubts)],
    ['NEXT TOPICS', bullets(manifest.nextTopics)]
  ], 'Do not re-explain what I already understood. Start with my open doubts if there are any, ' +
     'otherwise ask whether I am ready for the next topic.');
}

function buildResearchPrompt(manifest) {
  return assemblePrompt(manifest, 'I am continuing a research or writing task.', [
    ['TOPIC', manifest.topic],
    ['KEY POINTS AND SOURCES', bullets((manifest.keyPoints || []).map(function(k) {
      return k.point + (k.source ? ' (source: ' + k.source + ')' : '');
    }))],
    ['DRAFT SO FAR', manifest.draft],
    ['WHAT IS LEFT', bullets(manifest.remaining)]
  ], 'Keep the tone and format of the draft. Confirm in 2-3 sentences where this stands, ' +
     'then ask me which remaining part to work on.');
}

function buildGeneralPrompt(manifest) {
  return assemblePrompt(manifest, 'I am continuing a conversation.', [
    ['QUESTIONS AND ANSWERS', (manifest.questions || []).map(function(q) {
      return 'Q: ' + q.question + '\nA: ' + q.answer;
    }).join('\n\n')],
    ['STILL UNRESOLVED', bullets(manifest.unresolved)]
  ], 'Confirm briefly that you have the context, then help with anything unresolved ' +
     'or ask what I want to discuss next.');
}

function buildCodingPrompt(manifest) {
  var stack = [].concat(
    (manifest.techStack && manifest.techStack.frontend) || [],
    (manifest.techStack && manifest.techStack.backend)  || [],
    (manifest.techStack && manifest.techStack.database) || [],
    (manifest.techStack && manifest.techStack.devOps)   || [],
    (manifest.techStack && manifest.techStack.other)    || []
  ).join(', ') || 'Not detected';

  var endpoints = (manifest.apiEndpoints && manifest.apiEndpoints.length)
    ? manifest.apiEndpoints.map(function(e) {
        return '  ' + e.method + ' ' + e.path + '\n' +
               '  Description: ' + e.description + '\n' +
               '  Auth: ' + (e.authRequired ? 'Required' : 'Not required') + '\n' +
               '  Status: ' + (e.status || 'unknown') + '\n' +
               '  Request: ' + JSON.stringify(e.requestBody || {}) + '\n' +
               '  Response: ' + JSON.stringify(e.responseSchema || {});
      }).join('\n\n')
    : '  None detected';

  var models = (manifest.dataModels && manifest.dataModels.length)
    ? manifest.dataModels.map(function(m) {
        var fields = Object.entries(m.fields || {})
          .map(function(kv) { return '    - ' + kv[0] + ': ' + kv[1]; })
          .join('\n');
        return '  ' + m.name + '\n' +
               '  Description: ' + m.description + '\n' +
               '  Fields:\n' + fields + '\n' +
               '  Relationships: ' + (m.relationships || 'none') + '\n' +
               '  Validations: ' + (m.validations || 'none');
      }).join('\n\n')
    : '  None detected';

  var files = (manifest.codeFiles && manifest.codeFiles.length)
    ? manifest.codeFiles.map(function(f) {
        return '  FILE: ' + f.filename + ' (' + f.language + ')\n' +
               '  Purpose: ' + f.purpose + '\n' +
               '  Key Functions: ' + (f.keyFunctions || []).join(', ') + '\n' +
               '  Dependencies: ' + (f.dependencies || []).join(', ') + '\n' +
               '  Latest Code:\n```' + f.language + '\n' + f.latestCode + '\n```';
      }).join('\n\n')
    : '  None captured';

  var errors = (manifest.errorsEncountered && manifest.errorsEncountered.length)
    ? manifest.errorsEncountered.map(function(e) {
        return '  ERROR: ' + e.error + '\n' +
               '  Context: ' + (e.context || 'unknown') + '\n' +
               '  Root Cause: ' + e.cause + '\n' +
               '  Resolution: ' + (e.resolution || 'UNRESOLVED') + '\n' +
               '  Prevention: ' + (e.preventionNote || 'none');
      }).join('\n\n')
    : '  None';

  var failed = (manifest.failedApproaches && manifest.failedApproaches.length)
    ? manifest.failedApproaches.map(function(f) {
        return '  - Tried: ' + f.approach + '\n' +
               '    Failed because: ' + f.reason + '\n' +
               '    Lesson: ' + (f.lesson || 'none');
      }).join('\n\n')
    : '  None';

  var decisions = (manifest.decisions && manifest.decisions.length)
    ? manifest.decisions.map(function(d) {
        return '  - Decision: ' + d.decision + '\n' +
               '    Reasoning: ' + d.reasoning + '\n' +
               '    Alternatives considered: ' + (d.alternatives || 'none');
      }).join('\n\n')
    : '  None recorded';

  var completed = (manifest.completedFeatures && manifest.completedFeatures.length)
    ? manifest.completedFeatures.map(function(f) { return '  ✓ ' + f; }).join('\n')
    : '  None listed';

  var pending = (manifest.pendingFeatures && manifest.pendingFeatures.length)
    ? manifest.pendingFeatures.map(function(f) { return '  ○ ' + f; }).join('\n')
    : '  None listed';

  var arch = manifest.architecture || {};

  return '# RelayAI Context Transfer\n\n' +
    'I am continuing a development project. Below is a COMPLETE technical manifest ' +
    'generated from my previous ' + previousAi(manifest) + ' session. Please read it carefully and fully before responding.\n\n' +

    '----------------------------------------\n' +
    '  PROJECT: ' + manifestTitle(manifest) + '\n' +
    '----------------------------------------\n\n' +

    (manifest.goal ? '## GOAL\n' + manifest.goal + '\n\n' : '') +

    '## SUMMARY\n' +
    (manifest.summary || 'No summary available') + '\n\n' +

    '## TECH STACK\n' +
    stack + '\n\n' +

    '## ARCHITECTURE\n' +
    '**Overview:** ' + (arch.overview || 'Not documented') + '\n' +
    '**Frontend:** ' + (arch.frontend || 'Not documented') + '\n' +
    '**Backend:** ' + (arch.backend || 'Not documented') + '\n' +
    '**Database:** ' + (arch.database || 'Not documented') + '\n' +
    '**Deployment:** ' + (arch.deployment || 'Not documented') + '\n\n' +

    '## COMPLETED FEATURES\n' + completed + '\n\n' +

    '## PENDING FEATURES\n' + pending + '\n\n' +

    '## API ENDPOINTS\n' + endpoints + '\n\n' +

    '## DATA MODELS\n' + models + '\n\n' +

    '## CODE FILES\n' + files + '\n\n' +

    '## ERRORS ENCOUNTERED\n' + errors + '\n\n' +

    '## FAILED APPROACHES (DO NOT REPEAT THESE)\n' + failed + '\n\n' +

    '## TECHNICAL DECISIONS MADE\n' + decisions + '\n\n' +

    '## CURRENT STATUS\n' +
    (manifest.currentStatus || 'Unknown') + '\n\n' +

    '## NEXT STEPS (IN PRIORITY ORDER)\n' +
    ((manifest.nextSteps || []).map(function(s, i) { 
      return (i+1) + '. ' + s; 
    }).join('\n') || '  Continue from current status') + '\n\n' +

    '## IMPORTANT CONTEXT & CONVENTIONS\n' +
    (manifest.importantContext || 'None') + '\n\n' +

    '----------------------------------------\n\n' +

    'You now have the COMPLETE context of this project. ' +
    'Please confirm you have understood everything above, ' +
    'summarize the current state in 2-3 sentences, ' +
    'and ask me what we should work on next.';
}

if (typeof module !== 'undefined') module.exports = { buildPrompt, manifestTitle };
