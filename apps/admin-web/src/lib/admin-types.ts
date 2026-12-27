export type AdminOverview = {
  revenueMinor: number;
  paidOrders: number;
  activeTrips: number;
  ticketsToday: number;
  passengers: number;
  liveVehicles: number;
  generatedAt: string;
};

export type AdminTrip = {
  id: string;
  routeId: string;
  routeName: string;
  originName: string;
  destinationName: string;
  busId: string;
  plateNumber: string;
  departureTime: string;
  arrivalTime: string;
  status: string;
  basePrice: number;
  totalSeats: number;
  soldSeats: number;
  driverId: string | null;
};

export type AdminRoute = {
  id: string;
  name: string;
  originName: string;
  destinationName: string;
  durationMinutes: number;
};

export type AdminBus = {
  id: string;
  plateNumber: string;
  model: string | null;
  totalSeats: number;
  activeTrips: number;
};

export type AdminTransport = {
  locations: Array<{ id: string; name: string; type: string }>;
  routes: AdminRoute[];
  buses: AdminBus[];
  trips: AdminTrip[];
};

export type DriverRecord = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isActive: boolean;
  mustChangePassword: boolean;
};

export type AdminTicket = {
  id: string;
  ticketNo: string;
  status: string;
  issuedAt: string;
  passenger: string;
  passengerEmail: string;
  plateNumber: string;
  seatNo: string;
  tripId: string;
  routeName: string;
  originName: string;
  destinationName: string;
  departureTime: string;
  tripStatus: string;
  orderNo: string;
  amountMinor: number;
  currency: string;
};

export type FleetPosition = {
  tripId: string;
  busId: string;
  longitude: number;
  latitude: number;
  speedKph: number;
  headingDeg: number;
  recordedAt: string;
  sequence: number;
};

export type FleetTrip = {
  tripId: string;
  busId: string;
  plateNumber: string;
  model: string | null;
  routeName: string;
  originName: string;
  destinationName: string;
  departureTime: string;
  arrivalTime: string;
  status: string;
  routeGeometry: { type: 'LineString'; coordinates: number[][] } | null;
  latest: FleetPosition | null;
  ageSeconds: number | null;
  freshness: 'live' | 'delayed' | 'stale' | 'offline';
};

export type AdminReports = {
  /** The last 14 days, newest first; a day without sales is there with zeros. */
  dailySales: Array<{ date: string; tickets: number; revenueMinor: number }>;
  tripStatuses: Array<{ status: string; value: number }>;
  ticketStatuses: Array<{ status: string; value: number }>;
  occupancy: { seats: number; sold: number; percent: number };
  generatedAt: string;
};

export type AuditEntry = {
  id: string;
  action: string;
  entity: string;
  entityId: string;
  subject: string | null;
  departureTime: string | null;
  before: Record<string, string | null> | null;
  after: Record<string, string | null> | null;
  reason: string | null;
  createdAt: string;
  actor: string;
};
