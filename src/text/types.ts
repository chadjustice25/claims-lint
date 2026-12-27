/** Normalised text. at[i] is the offset in the source string of the first
 *  source character behind text[i]; end[i] is the offset just past the last. */
export interface MappedText {
  text: string;
  at: number[];
  end: number[];
}

/** A half-open range [start, end) of a MappedText's text. */
export interface Span {
  start: number;
  end: number;
}

export interface Paragraph extends Span {
  segments: Span[];
}

/** A block of the normalised text that stands apart from the sentences: a link's address
 *  and title, or an image's title (DESIGN.md 4.3). `link` is the index in the text at which
 *  the link stands. Inside the block, and inside the text before the first block, the offsets
 *  of a `MappedText` are in order; across them they are not. */
export interface Apart extends Span {
  link: number;
}
