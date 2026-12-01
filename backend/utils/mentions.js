// Extracts @username tokens from message text and resolves them against a
// list of candidate users (the other participant for 1:1 chats, or the
// group's members for group chats) so only real users can be mentioned.
export const extractMentions = (content, candidateUsers) => {
  if (!content || !candidateUsers?.length) return [];

  const usernameToId = new Map(
    candidateUsers.map((u) => [u.username.toLowerCase(), u._id]),
  );

  const mentionRegex = /@([a-zA-Z0-9_]{3,20})/g;
  const matched = new Set();
  let match;
  while ((match = mentionRegex.exec(content)) !== null) {
    const userId = usernameToId.get(match[1].toLowerCase());
    if (userId) matched.add(userId.toString());
  }

  return [...matched];
};
