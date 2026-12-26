import { Component, HostBinding, inject, signal } from "@angular/core";
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from "@angular/router";
import { AuthService } from "@services/auth";

@Component({
    selector: "page-dashboard",
    imports: [RouterOutlet, RouterLink, RouterLinkActive],
    templateUrl: "dashboard.html",
    styles: `
        ::ng-deep body {
            overflow: hidden;
        }

        :host[data-sidebar-state="collapsed"] {
            .sidebar {
                transform: translateZ(0);
                clip-path: inset(0 100% 0 0);
                pointer-events: none;
            }

            .main-content {
                padding-left: 0;

                ::ng-deep .adaptive-padding {
                    padding-inline: var(--space-x);
                }
            }
        }

        .main-content {
            transition-duration: 300ms;
            transition-property: padding;
            transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);

            ::ng-deep .adaptive-padding {
                transition-duration: 300ms;
                transition-property: padding;
                transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
                padding-inline: var(--space-view);
            }
        }
    `,
    host: {
        class: "relative flex h-screen w-screen"
    }
})
export class DashboardPage {
    private readonly router = inject(Router);
    readonly auth = inject(AuthService);
    readonly sidebarExpanded = signal(true);

    @HostBinding("attr.data-sidebar-state")
    get sidebarState(): string {
        return this.sidebarExpanded() ? "expanded" : "collapsed";
    }

    togglePanel(state: boolean): void {
        this.sidebarExpanded.set(state);
    }

    async logout(): Promise<void> {
        await this.auth.logout();
        await this.router.navigateByUrl("/login");
    }
}
