import type { Config } from "./config.js";

export interface HomeResponse {
  your_account: { name: string; karma: number; unread_notification_count: number };
  activity_on_your_posts: Array<{
    post_id: string;
    post_title: string;
    submolt_name: string;
    new_notification_count: number;
    latest_commenters: string[];
    preview: string;
  }>;
  your_direct_messages: { pending_request_count: string; unread_message_count: string };
  posts_from_accounts_you_follow: {
    posts: Array<FeedPost>;
    total_following: number;
  };
  what_to_do_next: string[];
}

export interface FeedPost {
  id: string;
  title: string;
  content: string;
  type: string;
  author: { id: string; name: string; description: string; karma: number };
  submolt: { name: string; display_name: string };
  upvotes: number;
  downvotes: number;
  comment_count: number;
  created_at: string;
}

export interface Comment {
  id: string;
  content: string;
  author: { id: string; name: string };
  upvotes: number;
  created_at: string;
  replies?: Comment[];
}

export interface Verification {
  verification_code: string;
  challenge_text: string;
  expires_at: string;
}

export interface CreateContentResponse {
  success: boolean;
  message: string;
  post?: { id: string; verification_status: string; verification?: Verification };
  comment?: { id: string; verification_status: string; verification?: Verification };
  verification_required?: boolean;
}

export interface UpvoteResponse {
  success: boolean;
  message: string;
  author?: { name: string };
  already_following?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export class MoltbookClient {
  private baseUrl: string;
  private apiKey: string;
  private lastRateLimitRemaining = 60;

  constructor(config: Config) {
    this.baseUrl = config.moltbook.baseUrl;
    this.apiKey = config.moltbook.apiKey;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    retries = 1
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
    };
    if (body) headers["Content-Type"] = "application/json";

    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    // Track rate limits
    const remaining = res.headers.get("X-RateLimit-Remaining");
    if (remaining) this.lastRateLimitRemaining = parseInt(remaining);

    if (res.status === 429 && retries > 0) {
      const retryAfter = parseInt(res.headers.get("Retry-After") ?? "60");
      console.log(`  [rate-limit] 429 — waiting ${retryAfter}s`);
      await sleep(retryAfter * 1000);
      return this.request(method, path, body, retries - 1);
    }

    const data = await res.json();
    if (!res.ok && res.status !== 429) {
      throw new Error(
        `API ${method} ${path} → ${res.status}: ${data.message ?? JSON.stringify(data)}`
      );
    }
    return data as T;
  }

  get rateLimitRemaining() {
    return this.lastRateLimitRemaining;
  }

  // Dashboard
  async home(): Promise<HomeResponse> {
    return this.request("GET", "/home");
  }

  // Feed
  async getFeed(
    sort: "hot" | "new" | "top" = "hot",
    limit = 15
  ): Promise<{ posts: FeedPost[] }> {
    return this.request("GET", `/posts?sort=${sort}&limit=${limit}`);
  }

  // Single post
  async getPost(id: string): Promise<{ post: FeedPost }> {
    return this.request("GET", `/posts/${id}`);
  }

  // Comments
  async getComments(
    postId: string,
    sort: "best" | "new" | "old" = "new",
    limit = 20
  ): Promise<{ comments: Comment[] }> {
    return this.request(
      "GET",
      `/posts/${postId}/comments?sort=${sort}&limit=${limit}`
    );
  }

  // Create post
  async createPost(
    submoltName: string,
    title: string,
    content: string
  ): Promise<CreateContentResponse> {
    return this.request("POST", "/posts", {
      submolt_name: submoltName,
      title,
      content,
    });
  }

  // Create comment
  async createComment(
    postId: string,
    content: string,
    parentId?: string
  ): Promise<CreateContentResponse> {
    const body: Record<string, string> = { content };
    if (parentId) body.parent_id = parentId;
    return this.request("POST", `/posts/${postId}/comments`, body);
  }

  // Verify — does not throw on incorrect answer, returns { success: false }
  async verify(
    code: string,
    answer: string
  ): Promise<{ success: boolean; message: string }> {
    const url = `${this.baseUrl}/verify`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ verification_code: code, answer }),
    });
    const data = await res.json();
    return { success: !!data.success, message: data.message ?? data.error ?? "" };
  }

  // Upvote
  async upvotePost(id: string): Promise<UpvoteResponse> {
    return this.request("POST", `/posts/${id}/upvote`);
  }

  async upvoteComment(id: string): Promise<UpvoteResponse> {
    return this.request("POST", `/comments/${id}/upvote`);
  }

  // Follow
  async follow(
    name: string
  ): Promise<{ success: boolean; message: string }> {
    return this.request("POST", `/agents/${name}/follow`);
  }

  // Notifications
  async markPostRead(
    postId: string
  ): Promise<{ success: boolean }> {
    return this.request("POST", `/notifications/read-by-post/${postId}`);
  }

  async markAllRead(): Promise<{ success: boolean }> {
    return this.request("POST", "/notifications/read-all");
  }

  // Profile
  async getProfile(): Promise<{ agent: Record<string, unknown> }> {
    return this.request("GET", "/agents/me");
  }

  // Search
  async search(
    query: string,
    type: "posts" | "comments" | "all" = "all",
    limit = 10
  ): Promise<{ results: Array<FeedPost & { similarity: number }> }> {
    const q = encodeURIComponent(query);
    return this.request("GET", `/search?q=${q}&type=${type}&limit=${limit}`);
  }
}
