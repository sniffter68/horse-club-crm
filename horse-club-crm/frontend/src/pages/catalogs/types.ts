export interface PublicationValues { isPublic?: boolean; imageUrl?: string | null; description?: string | null; role?: string | null; order?: number }
export interface ClientValues {
  telegramUserId?: string | null; telegramUsername?: string | null;
  vkId?: string | null; vkScreenName?: string | null;
  preferredTrainerId?: string | null; preferredHorseId?: string | null;
  birthDate?: string | null;
  clientType?: 'REGULAR' | 'ONE_TIME'; riderLevel?: string | null;
  name?: string; firstName: string; lastName?: string; phone?: string | null; email?: string | null;
  isRider: boolean; isPayer: boolean; preferences?: string; medicalNotes?: string;
}
export interface Client extends Omit<ClientValues, 'phone' | 'preferences' | 'medicalNotes'> {
  preferredTrainer?: { id: string; name: string } | null;
  preferredHorse?: { id: string; name: string } | null;
  deletedAt?: string | null;
  weightKg?: string | number | null;
  membership?: { planName: string; remainingUnits: number; totalUnits: number; status: string } | null;
  vkUserId?: string | null;
  id: string; createdAt: string; phone: string | null; preferences: string | null; medicalNotes?: string | null;
}
export type HorseAnimalType = 'HORSE' | 'PONY'

export interface HorseValues extends PublicationValues {
  animalType?: HorseAnimalType;
  allowIndividual?: boolean; allowGroup?: boolean; allowWalk?: boolean; allowSpecial?: boolean;
  status?: 'active' | 'rest' | 'sick' | 'quarantine';
  coat?: string | null; ownerType?: 'club' | 'private'; ownerId?: string | null;
  sex?: 'STALLION' | 'MARE' | 'GELDING' | null;
  birthYear?: number | null;
  maxRiderWeight?: number;
  feedingNotes?: string | null;
  name: string; breed?: string; riderLevel?: string; maxDailyMinutes: number; minRestMinutes: number; isUnavailable: boolean;
}
export interface Horse extends Omit<HorseValues, 'breed' | 'riderLevel'> { deletedAt?: string | null; id: string; breed: string | null; riderLevel: string | null;
  healthStatus?: 'HEALTHY' | 'TREATMENT' | 'QUARANTINE' | 'RETIRED';
  quarantineUntil?: string | null;
  status?: 'active' | 'rest' | 'sick' | 'quarantine'; maxRiderWeight?: number; maxDailyWorkloadMinutes?: number; requiredRestMinutes?: number }
export interface RelationPayment {
  id: string; amount: string | number; status: 'PENDING' | 'PAID' | 'REFUNDED' | 'CANCELLED';
  paidAt: string | null; createdAt: string; description?: string | null;
}
export interface RelationLesson {
  id: string; startTime: string; endTime: string; status: 'SCHEDULED' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';
  service: { id: string; title: string; name: string };
  trainer: { id: string; name: string };
  arena: { id: string; name: string } | null;
}
export interface RelationBooking {
  id: string; attended: boolean; attendanceStatus: 'PENDING' | 'ATTENDED' | 'NO_SHOW';
  lesson: RelationLesson; payments: RelationPayment[]; membership: { id: string } | null;
}
export interface HorseDetails extends Horse {
  owner?: { id: string; name: string; firstName: string; lastName: string } | null;
  stall?: { id: string; number?: string | null; name?: string | null; status: string; building?: { id: string; name: string } | null } | null;
  currentBoardingContract?: HorseDetails['boardingContracts'][number] | null;
  healthLogs: Array<{ id: string; type: 'VACCINATION' | 'FARRIER' | 'DEWORMING' | 'INSPECTION'; occurredAt: string; nextDueAt: string | null; notes: string | null }>;
  boardingContracts: Array<{ id: string; status: string; startsAt: string; endsAt: string | null; monthlyRate: string | number;
    client: { id: string; name: string; firstName: string; lastName: string } | null; stall: { id: string; number?: string | null; name: string | null } | null; payments: RelationPayment[] }>;
  bookings: Array<RelationBooking & { client: { id: string; name: string; firstName: string; lastName: string } }>;
}
export interface TrainerValues extends PublicationValues { allowIndividual?: boolean; allowGroup?: boolean; allowWalk?: boolean; allowSpecial?: boolean; commissionPercent?: number | string; name: string; vkId?: string | null; phone?: string | null; scheduleColor?: string | null; qualification?: string; maxDailyLoad: number; maxParallelLessons?: number; baseRate?: number }
export interface Trainer extends Omit<TrainerValues, 'baseRate' | 'phone' | 'qualification'> {
  user?: { id: string; email?: string; crmAccess: boolean } | null;
  fullName?: string; specializations?: string[]; isActive?: boolean;
  id: string; baseRate?: string | number; phone: string | null; qualification: string | null;
}
export interface ServiceValues extends PublicationValues {
  serviceDirection?: 'allowIndividual' | 'allowGroup' | 'allowWalk' | 'allowSpecial' | null;
  name?: string; title: string; durationMinutes: number; maxCapacity: number;
    isPerPerson?: boolean; trainerParticipation?: boolean; price?: number; cancellationWindowHours: number; allowMembership: boolean;
}
export interface Service extends Omit<ServiceValues, 'price'> { id: string; price?: string | number }
export interface ArenaValues { name: string; description?: string; capacity: number; isUnavailable: boolean }
export interface Arena extends Omit<ArenaValues, 'description'> { id: string; description: string | null; createdAt: string; updatedAt: string; maxRidersCapacity?: number; isActive?: boolean }
export interface StallValues { name?: string | null; type?: 'STALL' | 'PONY_PEN' | 'SERVICE'; description?: string; isUnavailable: boolean;
  buildingId?: string; row?: number; col?: number; rowSpan?: number; colSpan?: number;
  number?: string; zone?: 'MAIN' | 'SUMMER' | 'QUARANTINE'; side?: 'LEFT' | 'RIGHT'; position?: number }
export interface StallContractSummary {
  id: string; status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED'; startsAt: string; endsAt: string | null;
  horse: { id: string; name: string };
  client: { id: string; name: string; firstName: string; lastName: string } | null;
  payments?: RelationPayment[];
}
export interface Stall extends Omit<StallValues, 'description'> {
  horseId?: string | null; status?: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'QUARANTINE';
  id: string; description: string | null; createdAt: string; updatedAt: string; contracts?: StallContractSummary[];
}
