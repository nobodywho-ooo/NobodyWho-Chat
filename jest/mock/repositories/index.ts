import {
  deleteConversation,
  pinConversation,
  renameConversation,
  unpinConversation,
} from 'repositories';

jest.mock('repositories', () => ({
  ...jest.requireActual('repositories'),
  deleteConversation: jest.fn(),
  renameConversation: jest.fn(() => Promise.resolve()),
  pinConversation: jest.fn(() => Promise.resolve()),
  unpinConversation: jest.fn(() => Promise.resolve()),
}));

export const mockDeleteConversation = deleteConversation as jest.Mock;
export const mockRenameConversation = renameConversation as jest.Mock;
export const mockPinConversation = pinConversation as jest.Mock;
export const mockUnpinConversation = unpinConversation as jest.Mock;
