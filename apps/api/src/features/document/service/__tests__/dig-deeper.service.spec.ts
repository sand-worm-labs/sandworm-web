jest.mock('@/features/collaboration/yjs/yjs-document.service', () => ({ YjsDocumentService: class {} }));
jest.mock('@/features/workspace/service/workspace.service', () => ({ WorkspaceService: class {} }));

import { parseQuestions } from '../dig-deeper.service';

describe('parseQuestions', () => {
  it('reads the JSON array out of the answer, even with words around it', () => {
    expect(parseQuestions('Sure!\n["Who ran the Bybit exploit?", "Where did the ETH go?", "What else did they hack?"]\nHope that helps')).toEqual([
      'Who ran the Bybit exploit?',
      'Where did the ETH go?',
      'What else did they hack?',
    ]);
  });

  it('keeps three short, non-empty strings', () => {
    expect(parseQuestions(JSON.stringify(['a', '', 1, 'b', 'x'.repeat(200), 'c', 'd']))).toEqual(['a', 'b', 'c']);
  });

  it('gives none for an answer without an array', () => {
    expect(parseQuestions('I cannot help with that')).toEqual([]);
    expect(parseQuestions('[not json')).toEqual([]);
  });
});
