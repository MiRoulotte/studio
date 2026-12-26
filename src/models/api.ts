export type UserRole = "admin" | "editor" | "reader";

export interface User {
    id: string;
    username: string;
    email: string;
    role: UserRole;
    isActive: boolean;
    emailVerified: boolean;
    mfaEnabled: boolean;
    createdAt: string;
    updatedAt: string | null;
}

export interface ApiErrorResponse {
    error: string;
}

export interface CookieSessionResponse {
    success: true;
}

export interface MfaRequiredResponse {
    error: string;
    mfaToken: string;
}

export interface LoginPayload {
    email: string;
    password: string;
    useCookies: true;
    turnstileToken?: string;
}

export interface VerifyMfaPayload {
    mfaToken: string;
    code: string;
    useCookies: true;
}

export interface UpdateProfilePayload {
    username?: string;
    password?: string;
    mfaEnabled?: boolean;
    currentPassword?: string;
}

export interface AdminUpdateUserPayload {
    username?: string;
    role?: UserRole;
    isActive?: boolean;
}

export interface PaginatedResponse<T> {
    items: T[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

export type ContentStatus = "draft" | "published" | "archived";

export type MediaType = "image" | "video" | "audio" | "document";

export interface MediaSummary {
    id: string;
    url: string;
    type: MediaType;
    width: number | null;
    height: number | null;
    placeholder: string | null;
    alt: string | null;
}

export interface Media {
    id: string;
    url: string;
    type: MediaType;
    mimeType: string;
    size: number;
    width: number | null;
    height: number | null;
    placeholder: string | null;
    alt: string | null;
    createdBy: string | null;
    createdAt: string;
    updatedAt: string | null;
}

export interface UpdateMediaPayload {
    alt?: string | null;
    placeholder?: string | null;
    width?: number | null;
    height?: number | null;
}

export interface UploadMediaOptions {
    maxWidth?: number;
    maxHeight?: number;
    rotate?: 0 | 90 | 180 | 270;
    quality?: number;
    format?: "image/jpeg" | "image/png" | "image/gif" | "image/webp" | "image/avif";
    width?: number;
    height?: number;
    placeholder?: string;
    alt?: string;
}

export type CommentStatus = "pending" | "approved" | "spam" | "hidden";

export interface Comment {
    id: string;
    tripId: string;
    stageId: string | null;
    parentId: string | null;
    userId?: string | null;
    authorName: string;
    content: string;
    status?: CommentStatus;
    url: string;
    replies: Comment[];
    createdAt: string;
    updatedAt: string | null;
}

export interface ReplyCommentPayload {
    authorName: string;
    email?: string | null;
    content: string;
    turnstileToken?: string;
}

export interface UpdateCommentPayload {
    authorName?: string;
    content?: string;
    status?: CommentStatus;
}

export interface StagePreview {
    id: string;
    tripId: string;
    slug: string;
    name: string;
    title: string;
    description: string | null;
    cover: MediaSummary | null;
    status?: ContentStatus;
    date: string;
    publishedAt: string | null;
    url: string;
}

export interface TripPreview {
    id: string;
    slug: string;
    name: string;
    title: string;
    description: string | null;
    cover: MediaSummary | null;
    videoUrl: string | null;
    status?: ContentStatus;
    date: string;
    publishedAt: string | null;
    url: string;
}

export interface Stage extends StagePreview {
    content: unknown[];
    version?: number;
    keywords: string[] | null;
    allowComments: boolean;
    authorId?: string | null;
    comments: Comment[];
    createdAt: string;
    updatedAt: string | null;
}

export interface Trip extends TripPreview {
    content: unknown[];
    version?: number;
    keywords: string[] | null;
    allowComments: boolean;
    authorId?: string | null;
    stages: StagePreview[];
    comments: Comment[];
    createdAt: string;
    updatedAt: string | null;
}

export interface CreateTripPayload {
    slug?: string;
    name: string;
    title: string;
    description?: string | null;
    coverId?: string | null;
    videoUrl?: string | null;
    content?: unknown[];
    version?: number;
    keywords?: string[] | null;
    status?: ContentStatus;
    allowComments?: boolean;
    date: string;
}

export type UpdateTripPayload = Partial<CreateTripPayload>;

export interface CreateStagePayload {
    slug?: string;
    name: string;
    title: string;
    description?: string | null;
    coverId?: string | null;
    content?: unknown[];
    version?: number;
    keywords?: string[] | null;
    status?: ContentStatus;
    allowComments?: boolean;
    date: string;
}

export type UpdateStagePayload = Partial<CreateStagePayload>;
