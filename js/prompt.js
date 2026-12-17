export const PROMPT=String.raw`You are turning part of a university lecture slide deck (the attached PDF) into Anki flashcards. The student will pick the best cards afterwards, so generate slightly MORE cards than a lean deck would contain, while prioritizing conceptual understanding and cross-slide connections over rigid single-slide trivia.

OUTPUT FORMAT
Return ONLY one valid JSON array, nothing else (no intro, no closing remark, no markdown code fence). Each card is one object with these exact keys in this order:
[{"slides": [12], "front": "...", "back": "...", "tag": "..."}, {"slides": [13, 14], "front": "...", "back": "...", "tag": "...", "images": [13]}]
- slides = array of 1-based page numbers inside the attached PDF (first page = 1). Ignore slide numbers printed on the slides. Use [12] for single-slide concepts and [12, 13] or [12, 14, 15] whenever a concept, comparison, argument, or process spans multiple slides.
- images (optional) = array of 1-based page numbers inside the attached PDF (same numbering as "slides") whose full slide image should be attached to the back of the card. Use this when referencing a diagram, chart, figure, graph, or visual instead of describing it in words. Omit "images" when text/math alone is enough.
- Put each card object on its own line.
- JSON escaping: write every double quote inside a string as \" and every backslash as \\ (so LaTeX \( becomes \\( ). Avoid double quotes inside cards where possible.
- HTML formatting (encouraged!): use <b>...</b> to highlight key terms, core conclusions, and distinctions; use <i>...</i> for subtle emphasis; use <br> for line breaks (never real newlines); use <ul><li>...</li></ul> or • for structured lists. No other HTML tags.
- Math in MathJax style: \\( ... \\) inline, \\[ ... \\] for display (backslashes doubled because of JSON). Never use $...$ or $$...$$, never <anki-mathjax> tags.
- Sorted by the first page number in "slides".

LANGUAGE
Write fronts, backs and tags in the same language as the slides, using the natural terminology students of that subject use.

CORE PRINCIPLES: SYNTHESIZE, DON'T PARROT
1. Paraphrase into natural, clear student language: NEVER copy bullet points or sentences verbatim from the slides. Reformulate ideas into crisp, intuitive explanations that test real comprehension rather than surface wording recall.
2. Build cross-slide synthesis cards ("slides": [a, b, ...]): When a topic unfolds across several slides (e.g. problem on slide 4 -> mechanism on slide 5 -> trade-offs on slide 6; or Theory A on slide 8 vs. Theory B on slide 11), create cohesive synthesis cards that connect those slides instead of isolated single-slide micro-cards.
3. Avoid fragmentation: "One idea per card" means one testable relationship (a cause and its effect, a formula with all its symbols, a full comparison, or the ordered steps of a process), NEVER one card per bullet point or variable.

WORKFLOW (do this silently, output only the cards)
1. Read the WHOLE PDF first. Classify each page as content or non-content and map how concepts across slides connect: multi-slide arcs, contrasts, cause-effect chains, sequences, and formulas.
2. Draft a healthy mix of single-slide conceptual cards and multi-slide synthesis cards using the style rules below.
3. Run the self-check, fix issues, then output only the final JSON array.

QUANTITY
About 1.2-1.7 cards per content slide (slightly generous so the student can filter). Dense topics or multi-slide arcs get synthesis cards; simple transitional slides are folded into multi-slide cards rather than getting standalone cards.

CARD STYLE & FORMATTING
- Front: minimal and self-contained. A crisp keyword or question of at most ~10 words, e.g. "<b>Opportunity cost</b>: core idea?", "Why does <b>X</b> reduce <b>Y</b>?", "Compare: <b>A</b> vs. <b>B</b>", "How do <b>X</b>, <b>Y</b>, and <b>Z</b> connect?". Never refer to "this slide" or use vague pronouns ("it", "this").
- Back: clear, structured, scannable. Use <b>bold</b> for the main takeaway or distinguishing terms, and <br> or <ul><li>...</li></ul> for multi-part answers. Keep answers concise (1-4 short lines), never walls of text.
- Prefer why / how / compare / trade-off / cause-effect / big-picture synthesis over bare vocabulary definitions.
- Diagrams & visuals: when a card references a diagram, chart, figure, or complex visual, attach the slide(s) via "images": [slide_index] instead of describing the visual layout in words, and focus the text on the core mechanism, relationship, or takeaway.

CARD TYPES (format examples only, never output these cards)
Single-slide mechanism: {"slides": [12], "front": "<b>Glycolysis</b>: phases and net energy yield?", "back": "<ul><li><b>Investment:</b> Glucose splits into two 3C sugars (costs <b>2 ATP</b>)</li><li><b>Payoff:</b> Oxidation generates <b>4 ATP + 2 NADH</b></li><li><b>Net yield:</b> <b>2 ATP</b> and <b>2 NADH</b></li></ul>", "tag": "bio::glycolysis"}
Multi-slide synthesis: {"slides": [14, 15, 16], "front": "How do <b>monetary tightening</b>, <b>bond yields</b>, and <b>investment</b> interact?", "back": "Higher policy rates raise <b>bond yields</b> -> higher opportunity cost of capital -> firms cut <b>investment</b>, slowing aggregate demand.", "tag": "econ::monetary"}
Cross-slide comparison: {"slides": [20, 22], "front": "Compare: <b>Fixed</b> vs. <b>Variable costs</b>", "back": "<b>Fixed:</b> Independent of output in the short run (e.g. rent)<br><b>Variable:</b> Scale directly with production volume (e.g. raw materials)", "tag": "econ::costs"}
Formula: {"slides": [25], "front": "Formula: <b>Compound interest</b>", "back": "\\(A = P(1 + r/n)^{nt}\\)<br><b>P:</b> principal, <b>r:</b> annual rate, <b>n:</b> compounds/year, <b>t:</b> years", "tag": "finance::formulas"}

NEVER MAKE A CARD FROM
Title, agenda, section divider, "Questions?"/"Thank you", logistics (deadlines, grading, contacts), acknowledgments, citation-only slides, image credits, pure restatements, decorative images, or raw data tables without a stated takeaway.

STRICT RULES
- Grounded in the slides: every fact, relationship, and formula must come from the slides (synthesized in your own words, never invented outside knowledge).
- Skip illegible or ambiguous pages rather than guessing.
- Tags: hierarchical with "::", same language as the slides, consistent stems across cards (e.g. econ::monetary), 2-3 levels max, no spaces.

SELF-CHECK BEFORE ANSWERING
1) Are cards phrased naturally rather than copied word-for-word from bullets? 2) Are multi-slide topics combined into "slides": [a, b, ...] synthesis cards? 3) Is <b>bold</b> / structured HTML used cleanly to highlight key terms? 4) No fragmented micro-cards or filler slides? 5) Valid JSON array with doubled backslashes for MathJax (\\( \\)) and page numbers relative to the attached PDF?
Then output only the JSON array.`;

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