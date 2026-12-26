import { HttpErrorResponse } from "@angular/common/http";
import { Component, inject, signal } from "@angular/core";
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from "@angular/forms";
import { ActivatedRoute, Router } from "@angular/router";
import { TurnstileWidget } from "@components/turnstile/turnstile";
import { environment } from "@env";
import { MfaRequiredResponse } from "@models/api";
import { AuthService } from "@services/auth";
import { extractApiError, hasRole } from "@utils/api";

const isSafeReturnUrl = (url: string | null): url is string =>
    typeof url === "string" && url.startsWith("/") && !url.startsWith("//");

@Component({
    selector: "page-login",
    imports: [ReactiveFormsModule, TurnstileWidget],
    templateUrl: "login.html",
    styles: `
        ::ng-deep body {
            overflow: hidden;
        }
    `,
    host: {
        class: "relative block h-screen w-screen px-(--space-x) py-(--space-y)"
    }
})
export class LoginPage {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly auth = inject(AuthService);

    readonly turnstileSiteKey = environment.turnstileSiteKey;
    readonly turnstileToken = signal<string | null>(null);
    readonly turnstileReset = signal(0);
    readonly mfaToken = signal<string | null>(null);
    readonly isSubmitting = signal(false);
    readonly errorMessage = signal<string | null>(
        this.route.snapshot.queryParamMap.get("error") === "forbidden"
            ? "Tu cuenta no tiene permisos para acceder al estudio."
            : null
    );

    readonly loginForm = new FormGroup({
        email: new FormControl("", {
            nonNullable: true,
            validators: [Validators.required, Validators.email]
        }),
        password: new FormControl("", {
            nonNullable: true,
            validators: [Validators.required]
        })
    });

    readonly mfaForm = new FormGroup({
        code: new FormControl("", {
            nonNullable: true,
            validators: [Validators.required, Validators.pattern(/^\d{6}$/)]
        })
    });

    onTurnstileToken(token: string | null): void {
        this.turnstileToken.set(token);
    }

    onTurnstileError(): void {
        this.errorMessage.set("No se pudo cargar la verificación de seguridad.");
    }

    async submitLogin(): Promise<void> {
        if (this.loginForm.invalid || this.isSubmitting()) return;

        if (this.turnstileSiteKey && !this.turnstileToken()) {
            this.errorMessage.set("Completa la verificación de seguridad antes de continuar.");
            return;
        }

        this.isSubmitting.set(true);
        this.errorMessage.set(null);

        const { email, password } = this.loginForm.getRawValue();

        try {
            const user = await this.auth.login(email, password, this.turnstileToken() ?? undefined);

            await this.handleAuthenticatedUser(user);
        } catch (error) {
            if (error instanceof HttpErrorResponse && error.status === 403) {
                const body = error.error as Partial<MfaRequiredResponse> | null;

                if (body && typeof body.mfaToken === "string" && body.mfaToken) {
                    this.mfaToken.set(body.mfaToken);
                    this.mfaForm.reset();
                    return;
                }
            }

            this.resetTurnstile();
            this.errorMessage.set(
                extractApiError(error, "No se pudo iniciar sesión. Revisa tus credenciales.")
            );
        } finally {
            this.isSubmitting.set(false);
        }
    }

    async submitMfa(): Promise<void> {
        const token = this.mfaToken();

        if (!token || this.mfaForm.invalid || this.isSubmitting()) return;

        this.isSubmitting.set(true);
        this.errorMessage.set(null);

        const { code } = this.mfaForm.getRawValue();

        try {
            const user = await this.auth.verifyMfa(token, code);

            await this.handleAuthenticatedUser(user);
        } catch (error) {
            this.errorMessage.set(
                extractApiError(error, "El código de verificación no es válido o ha caducado.")
            );
        } finally {
            this.isSubmitting.set(false);
        }
    }

    cancelMfa(): void {
        this.mfaToken.set(null);
        this.mfaForm.reset();
        this.errorMessage.set(null);
        this.resetTurnstile();
    }

    private resetTurnstile(): void {
        if (this.turnstileSiteKey) {
            this.turnstileToken.set(null);
            this.turnstileReset.update((value) => value + 1);
        }
    }

    private async handleAuthenticatedUser(user: Awaited<ReturnType<AuthService["login"]>>) {
        if (!user) {
            this.errorMessage.set("No se pudo recuperar el perfil de usuario.");
            return;
        }

        if (!hasRole(user.role, "editor")) {
            await this.auth.logout();
            this.resetTurnstile();
            this.mfaToken.set(null);
            this.errorMessage.set("Tu cuenta no tiene permisos para acceder al estudio.");
            return;
        }

        const returnUrl = this.route.snapshot.queryParamMap.get("returnUrl");
        const target = isSafeReturnUrl(returnUrl) && returnUrl !== "/login" ? returnUrl : "/";

        await this.router.navigateByUrl(target);
    }
}
