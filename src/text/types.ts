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
