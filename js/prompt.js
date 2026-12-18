export const PROMPT_CARD_TYPES=[
  {id:'conceptual',label:'Why / How',desc:'Mechanisms, reasoning, cause & effect'},
  {id:'synthesis',label:'Cross-slide synthesis',desc:'Connect ideas spanning multiple slides'},
  {id:'comparison',label:'Comparisons',desc:'Compare A vs. B, trade-offs, distinctions'},
  {id:'definition',label:'Definitions & terms',desc:'Core terminology and classifications'},
  {id:'formula',label:'Formulas & equations',desc:'Equations with symbol meanings'},
  {id:'process',label:'Processes & steps',desc:'Ordered workflows and sequences'},
  {id:'visual',label:'Diagrams & visuals',desc:'Attach slide image for charts and figures'}
];

export const PROMPT_FOCUS_LEVELS=[
  {id:'facts',label:'Singular facts'},
  {id:'mostly_facts',label:'Mostly facts'},
  {id:'balanced',label:'Balanced'},
  {id:'mostly_concepts',label:'Mostly concepts'},
  {id:'concepts',label:'Overall concepts'}
];

export const PROMPT_LENGTHS=[
  {id:'short',label:'Ultra-short'},
  {id:'concise',label:'Concise'},
  {id:'detailed',label:'Detailed'}
];

export const PROMPT_QUANTITIES=[
  {id:'lean',label:'Lean'},
  {id:'standard',label:'Standard'},
  {id:'thorough',label:'Thorough'}
];

export const PROMPT_FRONT_STYLES=[
  {id:'mixed',label:'Mixed'},
  {id:'questions',label:'Questions'},
  {id:'keywords',label:'Keywords'}
];

export function defaultPromptCfg(){
  return{
    custom:'',
    length:'concise',
    focus:'mostly_concepts',
    quantity:'standard',
    frontStyle:'mixed',
    recallOnly:false,
    extra:false,
    types:{
      conceptual:true,
      synthesis:true,
      comparison:true,
      definition:true,
      formula:true,
      process:true,
      visual:true
    }
  };
}

export function normalizePromptCfg(raw){
  const d=defaultPromptCfg();
  if(!raw||typeof raw!=='object')return d;
  const custom=typeof raw.custom==='string'?raw.custom:'';
  const length=PROMPT_LENGTHS.some(x=>x.id===raw.length)?raw.length:d.length;
  const focus=PROMPT_FOCUS_LEVELS.some(x=>x.id===raw.focus)?raw.focus:d.focus;
  const quantity=PROMPT_QUANTITIES.some(x=>x.id===raw.quantity)?raw.quantity:d.quantity;
  const frontStyle=PROMPT_FRONT_STYLES.some(x=>x.id===raw.frontStyle)?raw.frontStyle:d.frontStyle;
  const recallOnly=typeof raw.recallOnly==='boolean'?raw.recallOnly:d.recallOnly;
  const extra=typeof raw.extra==='boolean'?raw.extra:d.extra;
  const types={...d.types};
  if(raw.types&&typeof raw.types==='object'){
    for(const t of PROMPT_CARD_TYPES){
      if(typeof raw.types[t.id]==='boolean')types[t.id]=raw.types[t.id];
    }
  }
  if(!Object.values(types).some(Boolean))types.conceptual=true;
  return{custom,length,focus,quantity,frontStyle,recallOnly,extra,types};
}

const FOCUS_INTRO={
  facts:'prioritizing crisp, atomic recall of specific facts, rules, and concrete details from individual slides.',
  mostly_facts:'favoring concrete, testable facts and specific mechanisms while connecting closely related slides when needed.',
  balanced:'balancing concrete single-slide facts and definitions with broader conceptual connections across slides.',
  mostly_concepts:'prioritizing conceptual understanding and cross-slide connections over rigid single-slide trivia.',
  concepts:'prioritizing big-picture conceptual understanding, overarching frameworks, and cross-slide synthesis over isolated trivia.'
};

const QUANTITY_INTRO={
  lean:'Be selective and focus only on the highest-yield takeaways,',
  standard:'The student will pick the best cards afterwards, so generate slightly MORE cards than a lean deck would contain, while',
  thorough:'The student will filter afterwards, so aim for thorough coverage of all testable material without repeating the same point, while'
};

const FOCUS_PRINCIPLE={
  facts:'Focus on crisp, testable facts from individual slides. Keep each card to one recall target; omit secondary details.',
  mostly_facts:'Favor concrete facts and mechanisms. Combine slides only when they explain the same tightly linked point.',
  balanced:'Balance focused facts with concise synthesis cards that connect a core relationship across slides.',
  mostly_concepts:'Favor concise synthesis of core relationships across slides. Keep each card to one cause-effect chain or comparison.',
  concepts:'Favor high-level frameworks and core relationships. Use one concise takeaway per card; leave supporting details out.'
};

const ATOMICITY_PRINCIPLE={
  facts:'Test one recall target per card. A formula may include its essential symbols; omit secondary facts.',
  mostly_facts:'Keep one testable point per card. A formula may include essential symbols; omit secondary details.',
  balanced:'Keep each card to one testable unit: fact, core cause-effect link, formula, or comparison.',
  mostly_concepts:'Keep each card to one core relationship or takeaway. Never cram several separable facts onto one card.',
  concepts:'Keep each card to one core framework takeaway. Split separable facts or omit weaker details.'
};

const QUANTITY_RULES={
  lean:'About 0.8-1.2 cards per content slide. Select high-value takeaways; skip minor details. These are loose targets, never a reason to lengthen a card.',
  standard:'About 1.2-1.7 cards per content slide. Cover distinct high-value points without duplication; these are loose targets, never a reason to lengthen a card.',
  thorough:'About 1.8-2.5 cards per content slide. Add distinct testable points, each kept compact; never lengthen cards to meet the target.'
};

const FRONT_STYLE_RULES={
  mixed:String.raw`minimal and self-contained, at most 10 words. Ask for one answer only; avoid broad multi-part questions. Examples: "<b>Opportunity cost</b>: core idea?", "<b>Glycolysis</b>: net ATP?", "<b>Fixed</b> vs. <b>variable costs</b>?" Never refer to "this slide" or use vague pronouns ("it", "this").`,
  questions:String.raw`a direct, self-contained question of at most 10 words asking for one answer. Examples: "Why does <b>X</b> reduce <b>Y</b>?", "How does <b>A</b> differ from <b>B</b>?", "What triggers <b>X</b>?" Never ask for multiple unrelated parts.`,
  keywords:String.raw`an ultra-crisp keyword prompt or short topic cue of at most ~8 words, e.g. "<b>Opportunity cost</b>: core idea", "<b>Glycolysis</b>: net ATP yield", "<b>Fixed</b> vs. <b>Variable costs</b>". Never refer to "this slide" or use vague pronouns ("it", "this").`
};

const BACK_LENGTH_RULES={
  short:String.raw`Back: at most 12 words (excluding MathJax/HTML tags); telegraphic fragments, not full sentences. No filler, restated question, or background.`,
  concise:String.raw`Back: at most 18 words (excluding MathJax/HTML tags); telegraphic fragments, not full sentences. No filler, restated question, or background.`,
  detailed:String.raw`Back: at most 18 words (excluding MathJax/HTML tags); detailed means precise word choice, not a longer explanation. Use a compact fragment; omit secondary details.`
};

const TYPE_EXAMPLES={
  conceptual:String.raw`Mechanism: {"slides": [12], "front": "<b>Competitive inhibition</b>: effect on \\(K_m\\), \\(V_{max}\\)?", "back": "<b>\\(K_m\\) ↑</b>; <b>\\(V_{max}\\) unchanged</b> (active-site competition).", "tag": "bio::enzymes"}`,
  synthesis:String.raw`Synthesis: {"slides": [14, 15, 16], "front": "Chain: <b>monetary tightening</b> → <b>investment</b>?", "back": "Rates ↑ → <b>bond yields ↑</b> → capital cost ↑ → <b>investment ↓</b>.", "tag": "econ::monetary"}`,
  comparison:String.raw`Comparison: {"slides": [20, 22], "front": "<b>Fixed</b> vs. <b>variable costs</b>?", "back": "<b>Fixed:</b> constant (rent)<br><b>Variable:</b> scales with output (materials)", "tag": "econ::costs"}`,
  definition:String.raw`Definition: {"slides": [7], "front": "<b>Opportunity cost</b>: definition?", "back": "Value of the <b>next best alternative</b> forgone.", "tag": "econ::basics"}`,
  formula:String.raw`Formula: {"slides": [25], "front": "<b>Compound interest</b>: formula?", "back": "\\(A = P(1 + r/n)^{nt}\\); <b>P</b> principal · <b>r</b> rate · <b>n</b>/year · <b>t</b> years", "tag": "finance::formulas"}`,
  process:String.raw`Process: {"slides": [12], "front": "<b>Glycolysis</b>: net yield per glucose?", "back": "<b>2 ATP</b> + <b>2 NADH</b> (4 ATP produced − 2 invested).", "tag": "bio::glycolysis"}`
};

export function buildBasePrompt(rawCfg){
  const cfg=normalizePromptCfg(rawCfg);
  const t=cfg.types;
  const customTrim=cfg.custom.trim();

  const intro=`You are turning part of a university lecture slide deck (the attached PDF) into Anki flashcards. ${QUANTITY_INTRO[cfg.quantity]} ${FOCUS_INTRO[cfg.focus]}`;

  const customBlock=customTrim?`\n\nSUBJECT-SPECIFIC INSTRUCTIONS\nApply these subject preferences when compatible with the required JSON schema and compact-back limits below.\n${customTrim}`:'';

  const imagesRule=t.visual
    ?`- images (optional) = array of 1-based page numbers inside the attached PDF (same numbering as "slides") whose full slide image should be attached to the back of the card. Use this when referencing a diagram, chart, figure, graph, or visual instead of describing it in words. Omit "images" when text/math alone is enough.`
    :`- images: Do NOT include an "images" key on any card; focus purely on text and math.`;

  const extraRule=cfg.extra
    ?`- extra = optional context shown with the answer after reveal; at most 60 words. Use only for a brief intuition, caveat, or worked-example note. Do not put anything required for fast recall only in extra.`
    :`- Do NOT include an "extra" key.`;

  const outputFormat=String.raw`OUTPUT FORMAT
Return ONLY one valid JSON array, nothing else (no intro, no closing remark, no markdown code fence). Each card is one object with these exact keys in this order:
[ {"slides": [12], "front": "...", "back": "..."`+(cfg.extra?String.raw`, "extra": "..."`:'')+String.raw`, "tag": "..."`+(t.visual?String.raw`, "images": [13]`:'')+String.raw`}, {"slides": [13, 14], "front": "...", "back": "..."`+(cfg.extra?String.raw`, "extra": "..."`:'')+String.raw`, "tag": "..."`+(t.visual?String.raw`, "images": [13]`:'')+String.raw`}] 
- slides = array of 1-based page numbers inside the attached PDF (first page = 1). Ignore slide numbers printed on the slides. Use [12] for single-slide concepts and [12, 13] or [12, 14, 15] whenever a concept, comparison, argument, or process spans multiple slides.
`+imagesRule+'\n'+extraRule+String.raw`
- Put each card object on its own line.
- tag = one or two short, descriptive topic tags, separated by spaces. Do not include the session name; the app adds it as the first tag.
- JSON escaping: write every double quote inside a string as \" and every backslash as \\ (so LaTeX \( becomes \\( ). Avoid double quotes inside cards where possible.
- HTML formatting (use sparingly): <b>...</b> for key terms; <br> or <ul><li>...</li></ul> ONLY for true 2–3 item lists/comparisons. Never write prose paragraphs inside <li>. No other HTML tags.
- Back: at most ${cfg.extra?'12':'18'} words (excluding MathJax/HTML tags). Use telegraphic fragments, NOT full sentences. Never restate the question, add intuition filler, or explain background context. If using bullets: max 3 bullets, max 6 words each. Formula cards may use up to 25 words when essential symbol definitions genuinely need room.
- Math in MathJax style: \\( ... \\) inline, \\[ ... \\] for display (backslashes doubled because of JSON). Never use $...$ or $$...$$, never <anki-mathjax> tags.
- Sorted by the first page number in "slides".`;

  const language=`LANGUAGE\nWrite fronts, backs and tags in the same language as the slides, using the natural terminology students of that subject use.`;

  const scopePrinciple=t.synthesis
    ?FOCUS_PRINCIPLE[cfg.focus]
    :`Keep cards anchored to individual slides (or tightly adjacent slides only if a single point is split across them) rather than broad multi-slide synthesis.`;

  const recallPrinciple=cfg.recallOnly
    ?`\n4. Top-of-head recall only: ONLY generate cards for core knowledge that a student genuinely needs to recall from memory without notes (key principles, essential facts, critical distinctions, core mechanisms). Explicitly skip background context, motivational examples, tangential anecdotes, obscure statistics, or reference details that do not need rote recall.`
    :'';

  const corePrinciples=`CORE PRINCIPLES: SYNTHESIZE, DON'T PARROT\n1. Paraphrase into natural student language: NEVER copy slide wording verbatim. Prefer precise technical terms and direct recall over added intuition or background.\n2. ${scopePrinciple}\n3. ${ATOMICITY_PRINCIPLE[cfg.focus]} Prefer two short cards (at most 18 words each) or drop minor details over cramming a multi-part explanation onto one back. Synthesis cards connect core cause → effect or A vs. B in one tight takeaway—never full slide summaries.${recallPrinciple}`;

  const workflow=`WORKFLOW (do this silently, output only the cards)\n1. Read the WHOLE PDF first. Classify each page as content or non-content and map how concepts across slides connect.\n2. Draft cards matching the target style, scope, and allowed card types below.\n3. Run the self-check, fix issues, then output only the final JSON array.`;

  const quantitySection=`QUANTITY\n${QUANTITY_RULES[cfg.quantity]}`;

  const visualStyleLine=t.visual
    ?`- Diagrams & visuals: when a card references a diagram, chart, figure, or complex visual, attach the slide(s) via "images": [slide_index] instead of describing the visual layout in words, and focus the text on the core mechanism, relationship, or takeaway.`
    :`- Diagrams & visuals: do NOT attach slide images or create cards that depend on viewing a visual diagram.`;

  const backRule=cfg.extra
    ?`Keep the recall back at most 12 words (excluding MathJax/HTML tags); formula backs may use up to 25 essential words. Put optional intuition, caveats, or a worked-example note in "extra" (at most 60 words).`
    :BACK_LENGTH_RULES[cfg.length];
  const styleSection=`CARD STYLE & FORMATTING\n- Front: ${FRONT_STYLE_RULES[cfg.frontStyle]}\n- Back: ${backRule}\n${visualStyleLine}`;

  const enabledExamples=Object.keys(TYPE_EXAMPLES).filter(k=>t[k]).map(k=>TYPE_EXAMPLES[k]);
  const excludedNotes=[];
  if(!t.formula)excludedNotes.push('Do NOT generate formula or equation memorization cards.');
  if(!t.definition)excludedNotes.push('Do NOT generate bare vocabulary or pure term-definition cards.');
  if(!t.comparison)excludedNotes.push('Do NOT generate comparison (A vs. B) cards.');
  if(!t.process)excludedNotes.push('Do NOT generate step-by-step process or sequence cards.');
  if(!t.synthesis)excludedNotes.push('Do NOT generate broad multi-slide synthesis cards.');
  if(!t.visual)excludedNotes.push('Do NOT attach slide images or generate visual/diagram-referencing cards.');
  if(!t.conceptual)excludedNotes.push('Avoid open-ended why/how conceptual essay questions.');

  const typesSection=`CARD TYPES (format and length examples only, never output these cards)\n${enabledExamples.join('\n')}\nBAD back: "Because the inhibitor competes with the substrate for the active site, higher substrate concentration can still restore Vmax, though more substrate is needed for half-maximal velocity."\nGOOD back: "<b>\\(K_m\\) ↑</b>, <b>\\(V_{max}\\) unchanged</b> (reversible active-site competition)."${excludedNotes.length?`\n\nEXCLUDED CARD TYPES\n- ${excludedNotes.join('\n- ')}`:''}`;

  const neverMake=`NEVER MAKE A CARD FROM\nTitle, agenda, section divider, "Questions?"/"Thank you", logistics (deadlines, grading, contacts), acknowledgments, citation-only slides, image credits, pure restatements, decorative images, or raw data tables without a stated takeaway.${cfg.recallOnly?' Also skip trivia, historical filler, and lookup-only reference details.':''}`;

  const strictRules=`STRICT RULES\n- Grounded in the slides: every fact, relationship, and formula must come from the slides (synthesized in your own words, never invented outside knowledge).\n- Skip illegible or ambiguous pages rather than guessing.\n- Tags: hierarchical with "::", same language as the slides, consistent stems across cards (e.g. econ::monetary), 2-3 levels max, no spaces.`;

  const selfCheck=String.raw`SELF-CHECK BEFORE ANSWERING
1) Are cards paraphrased and grounded in the slides? 2) Trim every back to AT MOST ${cfg.extra?'12':'18'} words (strip filler verbs, articles, restated questions, and extra examples); formula backs may use up to 25 essential words. If extra is enabled, keep it separate and under 60 words. 3) Is HTML sparse and clean? 4) Any card trying to cover 2+ separable facts? Split it or cut the weaker detail—no mini-essays. 5) Valid JSON array with doubled backslashes for MathJax (\\( \\)) and correct slide numbers?
Then output only the JSON array.`;

  return [
    intro+customBlock,
    outputFormat,
    language,
    corePrinciples,
    workflow,
    quantitySection,
    styleSection,
    typesSection,
    neverMake,
    strictRules,
    selfCheck
  ].join('\n\n');
}

export const PROMPT=buildBasePrompt(defaultPromptCfg());

const fmtRange=(a,b,word)=>a===b?`${word} ${a}`:`${word}s ${a}–${b}`;

export function buildBatchPrompt(b,slideTexts,basePrompt=PROMPT){
  const tStartPdf=b.targetStart-b.exportStart+1;
  const tEndPdf=b.targetEnd-b.exportStart+1;
  const mapLines=[
    `- Total pages in the attached PDF slice: ${b.slicePages}`
  ];
  if(b.hasLeadingOverlap){
    const leadEndPdf=b.targetStart-b.exportStart;
    mapLines.push(`- Leading overlap (context only): attached PDF ${fmtRange(1,leadEndPdf,'page')} -> Original ${fmtRange(b.exportStart,b.targetStart-1,'Slide')}`);
  }
  mapLines.push(`- Target slides (generate cards here): attached PDF ${fmtRange(tStartPdf,tEndPdf,'page')} -> Original ${fmtRange(b.targetStart,b.targetEnd,'Slide')}`);
  if(b.hasTrailingOverlap){
    mapLines.push(`- Trailing overlap (context only): attached PDF ${fmtRange(tEndPdf+1,b.slicePages,'page')} -> Original ${fmtRange(b.targetEnd+1,b.exportEnd,'Slide')}`);
  }

  const header=[
    `BATCH IDENTITY`,
    `Batch ${b.index} of ${b.totalBatches} · Target: Original ${fmtRange(b.targetStart,b.targetEnd,'Slide')} · Total deck: ${b.totalSlides} slides`,
    ``,
    `ATTACHED PDF PAGE MAPPING`,
    ...mapLines,
    ``,
    `CARD GENERATION & CROSS-BORDER RULES`,
    `- Generate cards covering the concepts in the target slides (Original ${fmtRange(b.targetStart,b.targetEnd,'Slide')}).`,
    `- Use the overlap slides to complete concepts, formulas, definitions, worked examples, or proofs that cross batch boundaries without cutting them off.`,
    `- Use the full-deck plain text below only for global context (terminology, abbreviations, notation, prerequisites, and avoiding premature cards for topics properly introduced in later batches).`,
    `- Do NOT generate standalone cards purely from overlap slides or other batches; if a concept spans a border, emit the card only if it is completed/primarily anchored in the target range, and avoid duplicating cards that belong mainly in a neighboring batch.`,
    `- Always record each card's ORIGINAL DECK SLIDE NUMBER (from the mapping above), NEVER the attached PDF's slice page number.`
  ].join('\n');

  const adaptedBase=String(basePrompt||PROMPT)
    .replace(
      /- slides = array of 1-based page numbers inside the attached PDF \(first page = 1\)\. Ignore slide numbers printed on the slides\./,
      '- slides = array of 1-based ORIGINAL DECK slide numbers from the mapping above (NEVER the attached PDF\'s slice page numbers).'
    )
    .replace(
      /- images \(optional\) = array of 1-based page numbers inside the attached PDF \(same numbering as "slides"\)/,
      '- images (optional) = array of 1-based ORIGINAL DECK slide numbers from the mapping above (same numbering as "slides")'
    )
    .replace(
      /page numbers relative to the attached PDF\?/,
      'original deck slide numbers from the mapping above?'
    );

  const deckLines=['=== FULL DECK PLAIN TEXT (REFERENCE CONTEXT FOR ALL SLIDES) ==='];
  for(let g=1;g<=b.totalSlides;g++){
    const txt=(slideTexts&&slideTexts[g-1])||'[No extractable text / image-only slide]';
    let tag='';
    if(g>=b.targetStart&&g<=b.targetEnd)tag=' [TARGET]';
    else if(g>=b.exportStart&&g<=b.exportEnd)tag=' [OVERLAP CONTEXT]';
    deckLines.push('');
    deckLines.push(`--- Slide ${g}${tag} ---`);
    deckLines.push(txt);
  }

  return header+'\n\n'+adaptedBase+'\n\n'+deckLines.join('\n');
}
