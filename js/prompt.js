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
  const types={...d.types};
  if(raw.types&&typeof raw.types==='object'){
    for(const t of PROMPT_CARD_TYPES){
      if(typeof raw.types[t.id]==='boolean')types[t.id]=raw.types[t.id];
    }
  }
  if(!Object.values(types).some(Boolean))types.conceptual=true;
  return{custom,length,focus,quantity,frontStyle,recallOnly,types};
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
  facts:'Focus on individual, testable facts: keep each card tightly scoped to one concrete detail, rule, or mechanism from a slide rather than broad multi-slide summaries.',
  mostly_facts:'Favor concrete single-slide facts and specific mechanisms. Only combine multiple slides ("slides": [a, b, ...]) when a single rule, example, or mechanism is directly split across adjacent slides.',
  balanced:'Mix single-slide factual/conceptual cards with multi-slide synthesis cards ("slides": [a, b, ...]) whenever a topic, comparison, or argument spans multiple slides.',
  mostly_concepts:'Build cross-slide synthesis cards ("slides": [a, b, ...]): when a topic unfolds across several slides (e.g. problem -> mechanism -> trade-offs, or Theory A vs. Theory B), connect those slides into cohesive synthesis cards instead of isolated micro-cards.',
  concepts:'Prioritize big-picture synthesis ("slides": [a, b, ...]): group related slides into overarching frameworks, cause-and-effect chains, and conceptual contrasts. Fold minor details into broader cards rather than creating standalone trivia cards.'
};

const ATOMICITY_PRINCIPLE={
  facts:'Keep cards atomic: one card should test one specific fact, rule, or distinction so it can be recalled quickly.',
  mostly_facts:'Keep each card focused on one concrete testable point (a rule, a mechanism, or a formula with its symbols), avoiding bloated multi-topic cards.',
  balanced:'"One idea per card" means one testable unit (a concrete fact, a cause-effect relationship, a formula with its symbols, or a comparison), never one card per bullet point.',
  mostly_concepts:'Avoid fragmentation: "One idea per card" means one testable relationship (a cause and its effect, a formula with all its symbols, a full comparison, or the ordered steps of a process), NEVER one card per bullet point or variable.',
  concepts:'Avoid fragmentation: combine tightly coupled sub-points into one cohesive conceptual card (an overarching mechanism, a full comparison, or a multi-step framework) rather than splitting them into isolated micro-cards.'
};

const QUANTITY_RULES={
  lean:'About 0.6-1.0 cards per content slide. Be selective: cover only the core, high-value points and skip minor or peripheral details.',
  standard:'About 1.2-1.7 cards per content slide (slightly generous so the student can filter). Dense topics or multi-slide arcs get synthesis cards; simple transitional slides are folded into multi-slide cards rather than getting standalone cards.',
  thorough:'About 1.8-2.5 cards per content slide. Cover both main concepts and important supporting details so the student has a comprehensive set of candidates to choose from, without duplicating the same point.'
};

const FRONT_STYLE_RULES={
  mixed:String.raw`minimal and self-contained. A crisp keyword or question of at most ~10 words, e.g. "<b>Opportunity cost</b>: core idea?", "Why does <b>X</b> reduce <b>Y</b>?", "Compare: <b>A</b> vs. <b>B</b>", "How do <b>X</b>, <b>Y</b>, and <b>Z</b> connect?". Never refer to "this slide" or use vague pronouns ("it", "this").`,
  questions:String.raw`written as a direct, self-contained question of at most ~12 words, e.g. "Why does <b>X</b> reduce <b>Y</b>?", "How does <b>A</b> differ from <b>B</b>?", "What triggers <b>X</b>?". Never refer to "this slide" or use vague pronouns ("it", "this").`,
  keywords:String.raw`an ultra-crisp keyword prompt or short topic cue of at most ~8 words, e.g. "<b>Opportunity cost</b>: core idea", "<b>Glycolysis</b>: net ATP yield", "<b>Fixed</b> vs. <b>Variable costs</b>". Never refer to "this slide" or use vague pronouns ("it", "this").`
};

const BACK_LENGTH_RULES={
  short:String.raw`ultra-concise and telegraphic (1-2 short lines or a few key words). Highlight the core answer in <b>bold</b> and omit extra prose so the card is fast to review.`,
  concise:String.raw`clear, structured, scannable. Use <b>bold</b> for the main takeaway or distinguishing terms, and <br> or <ul><li>...</li></ul> for multi-part answers. Keep answers concise (1-4 short lines), never walls of text.`,
  detailed:String.raw`thorough, clear, and well-structured (3-6 lines or structured bullets). Include key conditions, nuances, or brief context from the slides, using <b>bold</b> for takeaways and <br> or <ul><li>...</li></ul> for structure.`
};

const TYPE_EXAMPLES={
  conceptual:String.raw`Single-slide mechanism: {"slides": [12], "front": "Why does <b>competitive inhibition</b> increase apparent \\(K_m\\) without changing \\(V_{max}\\)?", "back": "Inhibitor competes with substrate for the <b>active site</b>, so higher substrate concentration restores <b>\\(V_{max}\\)</b>, but more substrate is needed to reach half-maximal velocity (higher <b>\\(K_m\\)</b>).", "tag": "bio::enzymes"}`,
  synthesis:String.raw`Multi-slide synthesis: {"slides": [14, 15, 16], "front": "How do <b>monetary tightening</b>, <b>bond yields</b>, and <b>investment</b> interact?", "back": "Higher policy rates raise <b>bond yields</b> -> higher opportunity cost of capital -> firms cut <b>investment</b>, slowing aggregate demand.", "tag": "econ::monetary"}`,
  comparison:String.raw`Cross-slide comparison: {"slides": [20, 22], "front": "Compare: <b>Fixed</b> vs. <b>Variable costs</b>", "back": "<b>Fixed:</b> Independent of output in the short run (e.g. rent)<br><b>Variable:</b> Scale directly with production volume (e.g. raw materials)", "tag": "econ::costs"}`,
  definition:String.raw`Core definition: {"slides": [7], "front": "<b>Opportunity cost</b>: definition?", "back": "The value of the <b>next best alternative</b> forgone when making a choice.", "tag": "econ::basics"}`,
  formula:String.raw`Formula: {"slides": [25], "front": "Formula: <b>Compound interest</b>", "back": "\\(A = P(1 + r/n)^{nt}\\)<br><b>P:</b> principal, <b>r:</b> annual rate, <b>n:</b> compounds/year, <b>t:</b> years", "tag": "finance::formulas"}`,
  process:String.raw`Process & steps: {"slides": [12], "front": "<b>Glycolysis</b>: phases and net energy yield?", "back": "<ul><li><b>Investment:</b> Glucose splits into two 3C sugars (costs <b>2 ATP</b>)</li><li><b>Payoff:</b> Oxidation generates <b>4 ATP + 2 NADH</b></li><li><b>Net yield:</b> <b>2 ATP</b> and <b>2 NADH</b></li></ul>", "tag": "bio::glycolysis"}`
};

export function buildBasePrompt(rawCfg){
  const cfg=normalizePromptCfg(rawCfg);
  const t=cfg.types;
  const customTrim=cfg.custom.trim();

  const intro=`You are turning part of a university lecture slide deck (the attached PDF) into Anki flashcards. ${QUANTITY_INTRO[cfg.quantity]} ${FOCUS_INTRO[cfg.focus]}`;

  const customBlock=customTrim?`\n\nSUBJECT-SPECIFIC INSTRUCTIONS (HIGHEST PRIORITY — follow these strictly, even if they override general rules below)\n${customTrim}`:'';

  const imagesRule=t.visual
    ?`- images (optional) = array of 1-based page numbers inside the attached PDF (same numbering as "slides") whose full slide image should be attached to the back of the card. Use this when referencing a diagram, chart, figure, graph, or visual instead of describing it in words. Omit "images" when text/math alone is enough.`
    :`- images: Do NOT include an "images" key on any card; focus purely on text and math.`;

  const outputFormat=String.raw`OUTPUT FORMAT
Return ONLY one valid JSON array, nothing else (no intro, no closing remark, no markdown code fence). Each card is one object with these exact keys in this order:
[{"slides": [12], "front": "...", "back": "...", "tag": "..."}, {"slides": [13, 14], "front": "...", "back": "...", "tag": "..."`+(t.visual?String.raw`, "images": [13]`:'')+String.raw`}]
- slides = array of 1-based page numbers inside the attached PDF (first page = 1). Ignore slide numbers printed on the slides. Use [12] for single-slide concepts and [12, 13] or [12, 14, 15] whenever a concept, comparison, argument, or process spans multiple slides.
`+imagesRule+String.raw`
- Put each card object on its own line.
- tag = one or two short, descriptive topic tags, separated by spaces. Do not include the session name; the app adds it as the first tag.
- JSON escaping: write every double quote inside a string as \" and every backslash as \\ (so LaTeX \( becomes \\( ). Avoid double quotes inside cards where possible.
- HTML formatting (encouraged!): use <b>...</b> to highlight key terms, core conclusions, and distinctions; use <i>...</i> for subtle emphasis; use <br> for line breaks (never real newlines); use <ul><li>...</li></ul> or • for structured lists. No other HTML tags.
- Math in MathJax style: \\( ... \\) inline, \\[ ... \\] for display (backslashes doubled because of JSON). Never use $...$ or $$...$$, never <anki-mathjax> tags.
- Sorted by the first page number in "slides".`;

  const language=`LANGUAGE\nWrite fronts, backs and tags in the same language as the slides, using the natural terminology students of that subject use.`;

  const scopePrinciple=t.synthesis
    ?FOCUS_PRINCIPLE[cfg.focus]
    :`Keep cards anchored to individual slides (or tightly adjacent slides only if a single point is split across them) rather than broad multi-slide synthesis.`;

  const recallPrinciple=cfg.recallOnly
    ?`\n4. Top-of-head recall only: ONLY generate cards for core knowledge that a student genuinely needs to recall from memory without notes (key principles, essential facts, critical distinctions, core mechanisms). Explicitly skip background context, motivational examples, tangential anecdotes, obscure statistics, or reference details that do not need rote recall.`
    :'';

  const corePrinciples=`CORE PRINCIPLES: SYNTHESIZE, DON'T PARROT\n1. Paraphrase into natural, clear student language: NEVER copy bullet points or sentences verbatim from the slides. Reformulate ideas into crisp, intuitive explanations that test real comprehension rather than surface wording recall.\n2. ${scopePrinciple}\n3. ${ATOMICITY_PRINCIPLE[cfg.focus]}${recallPrinciple}`;

  const workflow=`WORKFLOW (do this silently, output only the cards)\n1. Read the WHOLE PDF first. Classify each page as content or non-content and map how concepts across slides connect.\n2. Draft cards matching the target style, scope, and allowed card types below.\n3. Run the self-check, fix issues, then output only the final JSON array.`;

  const quantitySection=`QUANTITY\n${QUANTITY_RULES[cfg.quantity]}`;

  const visualStyleLine=t.visual
    ?`- Diagrams & visuals: when a card references a diagram, chart, figure, or complex visual, attach the slide(s) via "images": [slide_index] instead of describing the visual layout in words, and focus the text on the core mechanism, relationship, or takeaway.`
    :`- Diagrams & visuals: do NOT attach slide images or create cards that depend on viewing a visual diagram.`;

  const styleSection=`CARD STYLE & FORMATTING\n- Front: ${FRONT_STYLE_RULES[cfg.frontStyle]}\n- Back: ${BACK_LENGTH_RULES[cfg.length]}\n${visualStyleLine}`;

  const enabledExamples=Object.keys(TYPE_EXAMPLES).filter(k=>t[k]).map(k=>TYPE_EXAMPLES[k]);
  const excludedNotes=[];
  if(!t.formula)excludedNotes.push('Do NOT generate formula or equation memorization cards.');
  if(!t.definition)excludedNotes.push('Do NOT generate bare vocabulary or pure term-definition cards.');
  if(!t.comparison)excludedNotes.push('Do NOT generate comparison (A vs. B) cards.');
  if(!t.process)excludedNotes.push('Do NOT generate step-by-step process or sequence cards.');
  if(!t.synthesis)excludedNotes.push('Do NOT generate broad multi-slide synthesis cards.');
  if(!t.visual)excludedNotes.push('Do NOT attach slide images or generate visual/diagram-referencing cards.');
  if(!t.conceptual)excludedNotes.push('Avoid open-ended why/how conceptual essay questions.');

  const typesSection=`CARD TYPES (format examples only, never output these cards)\n${enabledExamples.join('\n')}${excludedNotes.length?`\n\nEXCLUDED CARD TYPES\n- ${excludedNotes.join('\n- ')}`:''}`;

  const neverMake=`NEVER MAKE A CARD FROM\nTitle, agenda, section divider, "Questions?"/"Thank you", logistics (deadlines, grading, contacts), acknowledgments, citation-only slides, image credits, pure restatements, decorative images, or raw data tables without a stated takeaway.${cfg.recallOnly?' Also skip trivia, historical filler, and lookup-only reference details.':''}`;

  const strictRules=`STRICT RULES\n- Grounded in the slides: every fact, relationship, and formula must come from the slides (synthesized in your own words, never invented outside knowledge).\n- Skip illegible or ambiguous pages rather than guessing.\n- Tags: hierarchical with "::", same language as the slides, consistent stems across cards (e.g. econ::monetary), 2-3 levels max, no spaces.`;

  const selfCheck=String.raw`SELF-CHECK BEFORE ANSWERING
1) Are cards phrased naturally rather than copied word-for-word from bullets? 2) Do cards follow the requested scope, length, allowed types, and any subject-specific instructions? 3) Is <b>bold</b> / structured HTML used cleanly to highlight key terms? 4) No fragmented micro-cards or filler slides? 5) Valid JSON array with doubled backslashes for MathJax (\\( \\)) and page numbers relative to the attached PDF?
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
