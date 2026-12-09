export interface DocSection {
  /** Stable id from the heading text ("intro" for text before the first heading). */
  id: string;
  /** Heading text; "" for the intro section. */
  heading: string;
  /** 1–6 for headings, 0 for the intro section. */
  level: number;
  /** Paragraphs, list items ("- " prefix) and table rows, one per line. */
  blocks: string[];
}

export interface DocModel {
  title: string;
  sections: DocSection[];
}

export interface SectionOption {
  id: string;
  label: string;
  level: number;
  words: number;
}
