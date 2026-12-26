import {
    afterNextRender,
    Component,
    effect,
    ElementRef,
    input,
    OnDestroy,
    output,
    viewChild
} from "@angular/core";

interface TurnstileApi {
    render: (
        container: HTMLElement,
        options: {
            sitekey: string;
            theme?: "auto" | "light" | "dark";
            callback?: (token: string) => void;
            "expired-callback"?: () => void;
            "error-callback"?: () => void;
        }
    ) => string;
    reset: (widgetId?: string) => void;
    remove: (widgetId: string) => void;
}

declare global {
    interface Window {
        turnstile?: TurnstileApi;
    }
}

const TURNSTILE_SCRIPT_ID = "cf-turnstile-script";
const TURNSTILE_SCRIPT_SRC =
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

const loadTurnstileScript = (): Promise<void> => {
    if (window.turnstile) {
        return Promise.resolve();
    }

    if (scriptPromise) {
        return scriptPromise;
    }

    scriptPromise = new Promise<void>((resolve, reject) => {
        const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;

        if (existing) {
            existing.addEventListener("load", () => resolve(), { once: true });
            existing.addEventListener(
                "error",
                () => {
                    scriptPromise = null;
                    reject(new Error("Turnstile load failed"));
                },
                { once: true }
            );
            return;
        }

        const script = document.createElement("script");

        script.id = TURNSTILE_SCRIPT_ID;
        script.src = TURNSTILE_SCRIPT_SRC;
        script.async = true;
        script.defer = true;
        script.addEventListener("load", () => resolve(), { once: true });
        script.addEventListener(
            "error",
            () => {
                scriptPromise = null;
                reject(new Error("Turnstile load failed"));
            },
            { once: true }
        );
        document.head.appendChild(script);
    });

    return scriptPromise;
};

@Component({
    selector: "app-turnstile",
    template: `<div #container class="min-h-[65px]"></div>`
})
export class TurnstileWidget implements OnDestroy {
    readonly siteKey = input.required<string>();
    readonly resetTrigger = input(0);
    readonly tokenChange = output<string | null>();
    readonly loadError = output<void>();

    private readonly container = viewChild.required<ElementRef<HTMLDivElement>>("container");
    private widgetId: string | null = null;
    private destroyed = false;

    constructor() {
        afterNextRender(() => {
            void this.mountWidget();
        });

        effect(() => {
            const trigger = this.resetTrigger();

            if (trigger > 0 && this.widgetId && window.turnstile) {
                this.tokenChange.emit(null);
                window.turnstile.reset(this.widgetId);
            }
        });
    }

    ngOnDestroy(): void {
        this.destroyed = true;

        if (this.widgetId && window.turnstile) {
            window.turnstile.remove(this.widgetId);
            this.widgetId = null;
        }
    }

    private async mountWidget(): Promise<void> {
        const siteKey = this.siteKey().trim();

        if (!siteKey) return;

        try {
            await loadTurnstileScript();

            if (this.destroyed || !window.turnstile) return;

            this.widgetId = window.turnstile.render(this.container().nativeElement, {
                sitekey: siteKey,
                theme: "auto",
                callback: (token) => this.tokenChange.emit(token),
                "expired-callback": () => this.tokenChange.emit(null),
                "error-callback": () => this.tokenChange.emit(null)
            });
        } catch {
            this.tokenChange.emit(null);
            this.loadError.emit();
        }
    }
}
