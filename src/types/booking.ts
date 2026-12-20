export type RoomType = 'Komunal Area' | 'Meeting Room' | 'All Area';

export type LayoutType =
  | 'Classroom (meja & kursi)'
  | 'U shape (meja & kursi)'
  | 'Hanya kursi';

export type EventType =
  | 'Meetup'
  | 'Workshop'
  | 'Talkshow'
  | 'FGD'
  | 'Conference'
  | 'Hackathon'
  | 'Bootcamp'
  | 'Competition'
  | 'Demo Day'
  | 'Awarding';

export type PicName = 'Frontdesk' | 'Fikri' | 'Irfan' | 'Arga';

export type ParticipantType =
  | 'Open for Public'
  | 'Internal Only'
  | 'Invitation Only';

export type BookingStatus =
  | 'Need Approval'
  | 'Approved'
  | 'Rejected'
  | 'Upcoming'
  | 'Done'
  | 'Canceled';

export const BOOKING_STATUS_OPTIONS: BookingStatus[] = [
  'Need Approval',
  'Approved',
  'Rejected',
  'Upcoming',
  'Done',
  'Canceled',
];

export interface BookingInput {
  organizationName: string;
  eventName: string;
  eventType: EventType;
  eventDescription: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  participantCount: number;
  picGsih: PicName;
  room: RoomType;
  layout?: LayoutType;
  participantType: ParticipantType;
  renterName: string;
  renterPhone: string;
  renterEmail: string;
  documentUrl: string;
  agreedTerms: boolean;
  signatureDataUrl: string;
}

export interface BookingRecord extends BookingInput {
  id: string;
  bookingCode: string;
  status: BookingStatus;
  createdAt: string;
  adminNote?: string;
  spreadsheetSynced?: boolean;
  googleCalendarEventId?: string;
  googleCalendarHtmlLink?: string;
}

export interface PublicBookingSlot {
  id: string;
  bookingCode: string;
  organizationName: string;
  eventName: string;
  eventType: EventType;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  participantCount: number;
  picGsih: PicName;
  room: RoomType;
  layout?: LayoutType;
  participantType: ParticipantType;
  status: BookingStatus;
}

export interface PublicHubSettings {
  whatsappNumber: string;
  googleFormUrl: string;
  autoResponseTemplate: string;
}

export interface AdminHubSettings extends PublicHubSettings {
  googleSheetWebhookUrl: string;
  googleSpreadsheetId?: string;
  operationalHolidayOverrides?: string[];
  autoResponseRejectedTemplate?: string;
  autoResponseRescheduleTemplate?: string;
}
