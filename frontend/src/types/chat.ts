export interface UserSearchResult {
  id: string;
  name: string;
  email: string;
  role: string;
  account_type?: string;
  dm_enabled: boolean;
}

export interface UserSearchListOut {
  users: UserSearchResult[];
}

export interface PeerSummary {
  id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role: string;
  college_id: string | null;
  dm_enabled: boolean;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reacted_by_me: boolean;
}

export interface ReplyPreviewOut {
  id: string;
  sender_id: string;
  sender_name: string | null;
  plaintext: string | null;
  is_deleted: boolean;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_name?: string | null;
  plaintext: string | null;
  reply_to_id: string | null;
  reply_to?: ReplyPreviewOut | null;
  is_deleted: boolean;
  delivered_at?: string | null;
  deleted_for_everyone_at?: string | null;
  reactions?: ReactionSummary[];
  created_at: string;
}

export interface ReactionToggleOut {
  message_id: string;
  conversation_id: string;
  reactions: ReactionSummary[];
}

export interface ConversationMemberItem {
  user_id: string;
  full_name: string;
  email: string;
  avatar_url: string | null;
  role: string;
  user_role: string;
  account_type: string;
  access_level: number;
  designation: string | null;
  department: string | null;
}

export interface ConversationMembersOut {
  conversation_id: string;
  type: ConversationType;
  title: string | null;
  is_muted: boolean;
  my_role: string;
  member_count: number;
  members: ConversationMemberItem[];
}

export type ConversationType = "dm" | "group" | "broadcast";

export interface ConversationItem {
  id: string;
  type: ConversationType;
  title: string | null;
  created_by: string;
  created_at: string;
  my_role: string;
  last_read_at: string;
  is_muted: boolean;
  unread_count: number;
  member_count: number;
  peer: PeerSummary | null;
  peer_user_id?: string | null;
  peer_account_type?: "student" | "faculty" | null;
  peer_dm_enabled?: boolean;
  peer_is_online?: boolean;
  peer_last_read_at?: string | null;
  latest_message: ChatMessage | null;
  last_message_preview?: string | null;
}

export interface ConversationListOut {
  conversations: ConversationItem[];
}

export interface MessageListOut {
  messages: ChatMessage[];
  next_cursor: string | null;
}

export interface SendMessagePayload {
  plaintext: string;
  reply_to_id?: string | null;
}

export type ReportCategory =
  | "harassment_bullying"
  | "threats_violence"
  | "abusive_explicit";

export type ReportStatus = "pending" | "reviewed" | "dismissed" | "action_taken";
export type ReportResolutionStatus = "reviewed" | "dismissed" | "action_taken";

export interface CreateReportPayload {
  message_id: string;
  category: ReportCategory;
  reason_text: string;
}

export interface ReportOut {
  id: string;
  reporter_id: string;
  reporter_name: string;
  reporter_email: string;
  reported_user_id: string;
  reported_user_name: string;
  reported_user_email: string;
  conversation_id: string;
  message_id: string;
  category: ReportCategory;
  reason_text: string;
  snapshot_plaintext: string;
  status: ReportStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type MessageReport = ReportOut;

export interface ReportListOut {
  reports: ReportOut[];
}

export type ChatRealtimeEvent =
  | {
      type: "new_message";
      conversation_id: string;
      message: ChatMessage;
    }
  | {
      type: "typing";
      conversation_id: string;
      user_id: string;
      full_name: string;
    }
  | {
      type: "message_deleted";
      conversation_id: string;
      message_id: string;
      deleted_at: string;
      deleted_by: string;
    }
  | {
      type: "user_dm_status";
      conversation_id?: string;
      user_id: string;
      dm_enabled: boolean;
    }
  | {
      type: "presence_update";
      conversation_id?: string;
      user_id: string;
      is_online: boolean;
    }
  | {
      type: "conversation_read";
      conversation_id: string;
      user_id: string;
      last_read_at: string;
    }
  | {
      type: "message_reaction";
      conversation_id: string;
      message_id: string;
      user_id: string;
      user_emoji: string | null;
      reactions: { emoji: string; count: number }[];
    }
  | {
      type: "conversation_members_updated";
      conversation_id: string;
    }
  | {
      type: "member_removed";
      conversation_id: string;
      user_id: string;
    };
