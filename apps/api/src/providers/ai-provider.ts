export interface EvidenceReference {
  readonly chunkId: string;
  readonly quote: string;
}

export interface DocumentAnalysisInput {
  readonly documentId: string;
  readonly instruction: string;
  readonly chunks: readonly {
    readonly id: string;
    readonly text: string;
  }[];
}

export interface CandidateFinding {
  readonly title: string;
  readonly interpretation: string;
  readonly evidence: readonly EvidenceReference[];
}

export interface AiProvider {
  readonly name: string;
  analyzeDocument(input: DocumentAnalysisInput): Promise<readonly CandidateFinding[]>;
}
