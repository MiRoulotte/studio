import { Component } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { ConfirmDialog } from "@components/confirm_dialog/confirm_dialog";
import { ToastContainer } from "@components/toast_container/toast_container";

@Component({
    selector: "body",
    imports: [RouterOutlet, ToastContainer, ConfirmDialog],
    template: `
        <router-outlet />
        <app-toast-container />
        <app-confirm-dialog />
    `
})
export class App {}
