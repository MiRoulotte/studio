import { HttpClient, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import {
    ContentStatus,
    CreateTripPayload,
    PaginatedResponse,
    Trip,
    TripPreview,
    UpdateTripPayload
} from "@models/api";
import { apiUrl } from "@utils/api";
import { firstValueFrom } from "rxjs";

export interface ListTripsQuery {
    status?: ContentStatus;
    page?: number;
    limit?: number;
}

@Injectable({
    providedIn: "root"
})
export class TripsService {
    private readonly http = inject(HttpClient);

    async list(query: ListTripsQuery = {}): Promise<PaginatedResponse<TripPreview>> {
        let params = new HttpParams();

        if (query.status) params = params.set("status", query.status);
        if (query.page) params = params.set("page", String(query.page));
        if (query.limit) params = params.set("limit", String(query.limit));

        return firstValueFrom(
            this.http.get<PaginatedResponse<TripPreview>>(apiUrl("/trips"), { params })
        );
    }

    async getById(idOrSlug: string): Promise<Trip> {
        return firstValueFrom(this.http.get<Trip>(apiUrl(`/trips/${idOrSlug}`)));
    }

    async create(payload: CreateTripPayload): Promise<Trip> {
        return firstValueFrom(this.http.post<Trip>(apiUrl("/trips"), payload));
    }

    async update(id: string, payload: UpdateTripPayload): Promise<Trip> {
        return firstValueFrom(this.http.patch<Trip>(apiUrl(`/trips/${id}`), payload));
    }

    async remove(id: string): Promise<void> {
        await firstValueFrom(this.http.delete<void>(apiUrl(`/trips/${id}`)));
    }
}
