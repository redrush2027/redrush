import { Injectable } from '@nestjs/common';
import { Subject, Observable } from 'rxjs';
import { filter, map } from 'rxjs/operators';

export interface RealtimeEvent {
  organizationId: string;
  propertyId?: string | null;
  type: 'booking' | 'kot' | 'housekeeping' | 'pos' | 'board' | 'feature_flags' | 'activity';
  action: string;
  payload?: Record<string, unknown>;
  timestamp: string;
}

@Injectable()
export class EventsService {
  private readonly subject = new Subject<RealtimeEvent>();

  emit(event: Omit<RealtimeEvent, 'timestamp'>): void {
    this.subject.next({
      ...event,
      timestamp: new Date().toISOString(),
    });
  }

  streamForOrganization(organizationId: string): Observable<MessageEvent> {
    return this.subject.asObservable().pipe(
      filter((ev) => ev.organizationId === organizationId),
      map((ev) => ({ data: ev } as MessageEvent)),
    );
  }
}
