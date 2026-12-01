import { encryptText, decryptText, isEncrypted } from "./encryption.js";

const decryptDoc = (doc) => {
  if (doc && isEncrypted(doc.content)) {
    try {
      doc.content = decryptText(doc.content);
    } catch (error) {
      console.error("Failed to decrypt message content:", error);
    }
  }
};

// Encrypts the `content` field at rest (in MongoDB) and transparently
// decrypts it on the way out, for any schema that has a `content: String`
// field (Message, GroupMessage). Pre-existing unencrypted documents are
// left as plain text (no migration needed, backward compatible).
export const encryptedContentPlugin = (schema) => {
  schema.pre("save", function (next) {
    if (this.isModified("content") && this.content && !isEncrypted(this.content)) {
      this.$locals.plainContent = this.content;
      this.content = encryptText(this.content);
    }
    next();
  });

  schema.post("save", function (doc) {
    if (doc.$locals.plainContent !== undefined) {
      doc.content = doc.$locals.plainContent;
    }
  });

  schema.post("find", function (docs) {
    if (Array.isArray(docs)) docs.forEach(decryptDoc);
  });

  schema.post("findOne", function (doc) {
    decryptDoc(doc);
  });
};
