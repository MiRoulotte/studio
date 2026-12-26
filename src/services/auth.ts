import { HttpClient, HttpContext } from "@angular/common/http";
import { computed, inject, Injectable, signal } from "@angular/core";
import { SKIP_AUTH_REFRESH } from "@interceptors/auth_refresh";
import {
    CookieSessionResponse,
    LoginPayload,
    UpdateProfilePayload,
    User,
    VerifyMfaPayload
} from "@models/api";
import { apiUrl, hasRole } from "@utils/api";
import { firstValueFrom } from "rxjs";

@Injectable({
    providedIn: "root"
})
export class AuthService {
    private readonly http = inject(HttpClient);
    private readonly userState = signal<User | null>(null);
    private readonly loadedState = signal(false);
    private sessionPromise: Promise<User | null> | null = null;

    readonly user = this.userState.asReadonly();
    readonly isLoaded = this.loadedState.asReadonly();
    readonly isAuthenticated = computed(() => this.userState() !== null);
    readonly isEditor = computed(() => hasRole(this.userState()?.role, "editor"));
    readonly isAdmin = computed(() => hasRole(this.userState()?.role, "admin"));

    async ensureSession(): Promise<User | null> {
        if (this.loadedState()) {
            return this.userState();
        }

        if (!this.sessionPromise) {
            this.sessionPromise = this.fetchProfile().finally(() => {
                this.sessionPromise = null;
            });
        }

        return this.sessionPromise;
    }

    async fetchProfile(): Promise<User | null> {
        try {
            const user = await firstValueFrom(this.http.get<User>(apiUrl("/auth/profile")));

            this.userState.set(user);
            return user;
        } catch {
            this.userState.set(null);
            return null;
        } finally {
            this.loadedState.set(true);
        }
    }

    async login(email: string, password: string, turnstileToken?: string): Promise<User | null> {
        const payload: LoginPayload = {
            email: email.trim().toLowerCase(),
            password,
            useCookies: true,
            ...(turnstileToken ? { turnstileToken } : {})
        };

        await firstValueFrom(
            this.http.post<CookieSessionResponse>(apiUrl("/auth/login"), payload, {
                context: new HttpContext().set(SKIP_AUTH_REFRESH, true)
            })
        );

        return this.fetchProfile();
    }

    async verifyMfa(mfaToken: string, code: string): Promise<User | null> {
        const payload: VerifyMfaPayload = {
            mfaToken,
            code: code.trim(),
            useCookies: true
        };

        await firstValueFrom(
            this.http.post<CookieSessionResponse>(apiUrl("/auth/verify-mfa"), payload, {
                context: new HttpContext().set(SKIP_AUTH_REFRESH, true)
            })
        );

        return this.fetchProfile();
    }

    async updateProfile(payload: UpdateProfilePayload): Promise<User> {
        const updated = await firstValueFrom(
            this.http.patch<User>(apiUrl("/auth/profile"), payload)
        );

        if (payload.password) {
            this.clearSession();
        } else {
            this.userState.set(updated);
        }

        return updated;
    }

    async logout(): Promise<void> {
        try {
            await firstValueFrom(
                this.http.delete<void>(apiUrl("/auth/logout"), {
                    context: new HttpContext().set(SKIP_AUTH_REFRESH, true)
                })
            );
        } finally {
            this.clearSession();
        }
    }

    clearSession(): void {
        this.userState.set(null);
        this.loadedState.set(true);
    }
}
