import { SetMetadata } from '@nestjs/common';

export const TRAINER_HIDDEN_FIELDS = 'rbac:trainer-hidden-fields';
export const VET_SPECIALIST_CONTACTS = 'rbac:vet-specialist-contacts';

export const SanitizeTrainerFields = (...fields: string[]): MethodDecorator & ClassDecorator =>
  SetMetadata(TRAINER_HIDDEN_FIELDS, fields);

export const VetSpecialistContacts = (location: 'catalog' | 'record'): ClassDecorator =>
  SetMetadata(VET_SPECIALIST_CONTACTS, location);
