import { useState, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import {
  FaTimes,
  FaCamera,
  FaUser,
  FaLock,
  FaShieldAlt,
} from "react-icons/fa";
import toast from "react-hot-toast";

const TABS = [
  { id: "profile", label: "Profile", icon: FaUser },
  { id: "privacy", label: "Privacy", icon: FaShieldAlt },
  { id: "account", label: "Account", icon: FaLock },
];

function UserProfileModal({ user, onClose, onUpdate, initialTab = "profile" }) {
  const [activeTab, setActiveTab] = useState(initialTab);

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-neutral-800 rounded-xl shadow-xl w-[95%] sm:w-full max-w-md animate-slide-up max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-700">
          <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
            Settings
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-700 text-neutral-500 dark:text-neutral-400 transition-colors"
            aria-label="Close"
          >
            <FaTimes className="w-5 h-5" />
          </button>
        </div>

        <div className="flex border-b border-neutral-200 dark:border-neutral-700">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 flex items-center justify-center gap-2 py-3 text-sm font-semibold transition-colors relative ${
                activeTab === tab.id
                  ? "text-primary-600 dark:text-primary-400"
                  : "text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
              {activeTab === tab.id && (
                <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary-500" />
              )}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto custom-scrollbar flex-1">
          {activeTab === "profile" && (
            <ProfileTab user={user} onClose={onClose} onUpdate={onUpdate} />
          )}
          {activeTab === "privacy" && <PrivacyTab user={user} />}
          {activeTab === "account" && (
            <AccountTab user={user} onClose={onClose} />
          )}
        </div>
      </div>
    </div>
  );
}

function ProfileTab({ user, onClose, onUpdate }) {
  const [formData, setFormData] = useState({
    username: user?.username || "",
    bio: user?.bio || "",
    avatar: user?.avatar || "",
  });
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const { updateProfile, uploadAvatar } = useAuth();

  const handleAvatarFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingAvatar(true);
    try {
      const result = await uploadAvatar(file);
      if (result.success) {
        setFormData((prev) => ({ ...prev, avatar: result.data.avatar }));
        toast.success("Photo updated!");
      } else {
        toast.error(result.error);
      }
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSuccess(false);
    setLoading(true);

    try {
      const result = await updateProfile(formData);

      if (result.success) {
        setSuccess(true);
        setTimeout(() => {
          onUpdate?.();
        }, 1200);
      } else {
        setError(result.error);
      }
    } catch (err) {
      setError("An unexpected error occurred. Please try again.");
      console.error("Update profile error:", err);
    } finally {
      setLoading(false);
    }
  };

  const generateAvatarOptions = () => {
    const colors = [
      "6366f1",
      "8b5cf6",
      "ec4899",
      "ef4444",
      "f97316",
      "eab308",
      "22c55e",
      "06b6d4",
    ];

    return colors.map((color) => {
      const avatarUrl = `https://ui-avatars.com/api/?name=${formData.username || user?.username || "User"}&background=${color}&color=fff`;

      return (
        <button
          key={color}
          type="button"
          onClick={() =>
            setFormData((prev) => ({ ...prev, avatar: avatarUrl }))
          }
          className={`relative w-12 h-12 rounded-full overflow-hidden border-2 transition-all ${
            formData.avatar === avatarUrl
              ? "border-primary-500 scale-110"
              : "border-transparent hover:border-primary-300"
          }`}
        >
          <img
            src={avatarUrl}
            alt="Avatar option"
            className="w-full h-full object-cover"
          />
        </button>
      );
    });
  };

  return (
    <form onSubmit={handleSubmit} className="p-4">
      {error && (
        <div className="bg-error-500/10 border border-error-500/50 text-error-600 dark:text-error-500 p-3 rounded-lg text-sm mb-4">
          {error}
        </div>
      )}

      {success && (
        <div className="bg-success-500/10 border border-success-500/50 text-success-600 dark:text-success-500 p-3 rounded-lg text-sm mb-4">
          Profile updated successfully!
        </div>
      )}

      <div className="space-y-4">
        <div className="flex flex-col items-center mb-4">
          <div className="relative mb-4">
            <img
              src={formData.avatar || user?.avatar || "/default-avatar.svg"}
              alt={user?.username}
              className="w-24 h-24 rounded-full object-cover"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-primary-600 hover:bg-primary-700 text-white flex items-center justify-center shadow-lg transition-colors disabled:opacity-60"
              aria-label="Upload photo"
            >
              {uploadingAvatar ? (
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <FaCamera className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleAvatarFileChange}
            />
          </div>

          <p className="text-xs text-neutral-400 mb-2">
            Or pick a generated avatar
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {generateAvatarOptions()}
          </div>
        </div>

        <div>
          <label htmlFor="username" className="form-label">
            Username
          </label>
          <input
            id="username"
            name="username"
            type="text"
            value={formData.username}
            onChange={handleChange}
            className="input"
            placeholder="Your username"
          />
        </div>

        <div>
          <label htmlFor="bio" className="form-label">
            Bio
          </label>
          <textarea
            id="bio"
            name="bio"
            value={formData.bio}
            onChange={handleChange}
            className="input min-h-[100px]"
            placeholder="Write a short bio about yourself..."
          />
        </div>
      </div>

      <div className="mt-6 flex space-x-3">
        <button type="button" onClick={onClose} className="btn btn-outline flex-1">
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading}
          className="btn btn-primary flex-1 flex justify-center items-center"
        >
          {loading ? (
            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
          ) : (
            "Save Changes"
          )}
        </button>
      </div>
    </form>
  );
}

function PrivacyTab({ user }) {
  const { updatePrivacy } = useAuth();
  const [lastSeenVisibility, setLastSeenVisibility] = useState(
    user?.lastSeenVisibility || "everyone",
  );
  const [readReceiptsEnabled, setReadReceiptsEnabled] = useState(
    user?.readReceiptsEnabled !== false,
  );
  const [saving, setSaving] = useState(false);

  const handleLastSeenChange = async (value) => {
    setLastSeenVisibility(value);
    setSaving(true);
    const result = await updatePrivacy({ lastSeenVisibility: value });
    setSaving(false);
    if (result.success) {
      toast.success("Privacy setting updated");
    } else {
      toast.error(result.error);
      setLastSeenVisibility(user?.lastSeenVisibility || "everyone");
    }
  };

  const handleReadReceiptsToggle = async () => {
    const next = !readReceiptsEnabled;
    setReadReceiptsEnabled(next);
    setSaving(true);
    const result = await updatePrivacy({ readReceiptsEnabled: next });
    setSaving(false);
    if (result.success) {
      toast.success(next ? "Read receipts enabled" : "Read receipts disabled");
    } else {
      toast.error(result.error);
      setReadReceiptsEnabled(!next);
    }
  };

  return (
    <div className="p-4 space-y-6">
      <div>
        <h3 className="text-sm font-bold text-neutral-900 dark:text-white mb-1">
          Last seen &amp; online
        </h3>
        <p className="text-xs text-neutral-500 mb-3">
          Who can see when you were last online
        </p>
        <div className="space-y-2">
          {[
            { value: "everyone", label: "Everyone" },
            { value: "contacts", label: "My contacts only" },
            { value: "nobody", label: "Nobody" },
          ].map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={saving}
              onClick={() => handleLastSeenChange(opt.value)}
              className={`w-full flex items-center justify-between px-4 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                lastSeenVisibility === opt.value
                  ? "bg-primary-50 dark:bg-primary-900/30 text-primary-600 dark:text-primary-400"
                  : "hover:bg-neutral-50 dark:hover:bg-neutral-700/30 text-neutral-700 dark:text-neutral-300"
              }`}
            >
              {opt.label}
              {lastSeenVisibility === opt.value && (
                <span className="w-2 h-2 rounded-full bg-primary-500" />
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-neutral-200 dark:border-neutral-700 pt-4">
        <button
          type="button"
          disabled={saving}
          onClick={handleReadReceiptsToggle}
          className="w-full flex items-center justify-between"
        >
          <div className="text-left">
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
              Read receipts
            </h3>
            <p className="text-xs text-neutral-500 max-w-[260px]">
              If turned off, you won't see read receipts from others either.
            </p>
          </div>
          <div
            className={`w-11 h-6 rounded-full transition-colors relative flex-shrink-0 ${
              readReceiptsEnabled
                ? "bg-primary-500"
                : "bg-neutral-300 dark:bg-neutral-600"
            }`}
          >
            <span
              className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
                readReceiptsEnabled ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </div>
        </button>
      </div>
    </div>
  );
}

function AccountTab({ user, onClose }) {
  const { changePassword, deleteAccount } = useAuth();
  const hasPassword = !!user?.hasPassword;

  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const PASSWORD_POLICY = /^(?=.*[A-Za-z])(?=.*\d).{6,}$/;

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError("");

    if (newPassword !== confirmPassword) {
      return setPasswordError("New passwords do not match");
    }
    if (!PASSWORD_POLICY.test(newPassword)) {
      return setPasswordError(
        "Password must be at least 6 characters and include a letter and a number",
      );
    }

    setSavingPassword(true);
    const result = await changePassword(currentPassword, newPassword);
    setSavingPassword(false);

    if (result.success) {
      toast.success("Password updated successfully");
      setShowPasswordForm(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } else {
      setPasswordError(result.error);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== "DELETE") return;
    setDeleting(true);
    const result = await deleteAccount();
    setDeleting(false);

    if (result.success) {
      toast.success("Account deleted");
      onClose?.();
      window.location.href = "/login";
    } else {
      toast.error(result.error);
    }
  };

  return (
    <div className="p-4 space-y-6">
      <div>
        <h3 className="text-sm font-bold text-neutral-900 dark:text-white mb-3">
          Password
        </h3>

        {!showPasswordForm ? (
          <button
            type="button"
            onClick={() => setShowPasswordForm(true)}
            className="btn btn-outline w-full"
          >
            {hasPassword ? "Change password" : "Set a password"}
          </button>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-3">
            {passwordError && (
              <div className="bg-error-500/10 border border-error-500/50 text-error-600 dark:text-error-500 p-3 rounded-lg text-sm">
                {passwordError}
              </div>
            )}
            {hasPassword && (
              <input
                type="password"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="input"
                required
              />
            )}
            <input
              type="password"
              placeholder="New password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="input"
              required
            />
            <input
              type="password"
              placeholder="Confirm new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="input"
              required
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowPasswordForm(false);
                  setPasswordError("");
                }}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPassword}
                className="btn btn-primary flex-1 flex justify-center items-center"
              >
                {savingPassword ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  "Update"
                )}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="border-t border-neutral-200 dark:border-neutral-700 pt-4">
        <h3 className="text-sm font-bold text-error-600 dark:text-error-500 mb-1">
          Delete account
        </h3>
        <p className="text-xs text-neutral-500 mb-3">
          Permanently deletes your account. Your past messages stay visible
          to others, attributed to a deleted user. This cannot be undone.
        </p>

        {!showDeleteConfirm ? (
          <button
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            className="btn w-full bg-error-50 dark:bg-error-900/20 text-error-600 dark:text-error-500 hover:bg-error-100 dark:hover:bg-error-900/30"
          >
            Delete my account
          </button>
        ) : (
          <div className="space-y-3 bg-error-50 dark:bg-error-900/10 p-3 rounded-xl">
            <p className="text-xs font-semibold text-error-600 dark:text-error-500">
              Type DELETE to confirm:
            </p>
            <input
              type="text"
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
              className="input"
              placeholder="DELETE"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText("");
                }}
                className="btn btn-outline flex-1"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleteConfirmText !== "DELETE" || deleting}
                onClick={handleDeleteAccount}
                className="btn flex-1 flex justify-center items-center bg-error-600 hover:bg-error-700 text-white disabled:opacity-50"
              >
                {deleting ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  "Permanently Delete"
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default UserProfileModal;
