import type { AiProvider, CandidateFinding, DocumentAnalysisInput } from "./ai-provider";

/** Deterministic provider for local development and tests; input stays document-scoped. */
export class MockAiProvider implements AiProvider {
  public readonly name = "mock";

  public async analyzeDocument(input: DocumentAnalysisInput): Promise<readonly CandidateFinding[]> {
    const firstChunk = input.chunks[0];
    if (!firstChunk) {
      return [];
    }

    const excerpt = firstChunk.text.slice(0, 160);
    return [{
      title: `Document ${input.documentId.slice(0, 8)} summary`,
      interpretation: `Mock analysis for instruction: ${input.instruction}. Source excerpt: ${excerpt}`,
      evidence: [{ chunkId: firstChunk.id, quote: excerpt }],
    }];
  }
}
