export type VenueCategory = 'Classroom' | 'Laboratory' | 'Hall';

export const VENUE_CATEGORIES: readonly VenueCategory[] = ['Classroom', 'Laboratory', 'Hall'] as const;
export const BOOKABLE_ROOM_CATEGORIES = ['Classroom', 'Laboratory'] as const;

export const FLOOR_ORDER = [
  'Ground Floor',
  '1st Floor',
  '2nd Floor',
  '3rd Floor',
  '4th Floor',
  'Not specified',
] as const;

export interface RoomFacilities {
  wifi: 'Available' | 'Not Available';
  projector: 'Available' | 'Not Available';
  smartBoard: 'Available' | 'Not Available';
}

export const DEFAULT_PROVISIONAL_ROOM_FACILITIES: RoomFacilities = {
  wifi: 'Available',
  projector: 'Available',
  smartBoard: 'Not Available',
};

const PROVISIONAL_CAPACITIES = [50, 52, 54, 55, 56, 58, 60] as const;

export function getDeterministicProvisionalCapacity(seedId: string): number {
  let hash = 0;
  for (let i = 0; i < seedId.length; i++) {
    hash = (hash * 31 + seedId.charCodeAt(i)) >>> 0;
  }
  return PROVISIONAL_CAPACITIES[hash % PROVISIONAL_CAPACITIES.length];
}

export interface CampusVenueSeed {
  id: string;
  originalName: string;
  displayName: string;
  category: VenueCategory;
  block: string;
  floor: string;
  location: string | null;
  description: string;
  capacity?: number | null;
  capacityLabel?: string | null;
  capacityMin?: number | null;
  capacityMax?: number | null;
  capacityProvisional?: boolean;
  facilities?: RoomFacilities;
}

export const CAMPUS_HALL_SEEDS: readonly CampusVenueSeed[] = [
  {
    id: 'HALL-001',
    originalName: 'Main Auditorium',
    displayName: 'Main Auditorium',
    category: 'Hall',
    block: 'Separate Area / Not part of a listed block',
    floor: 'Not specified',
    location: 'Separate Area',
    capacity: 2000,
    capacityLabel: '2,000',
    capacityMin: 2000,
    capacityMax: 2000,
    capacityProvisional: false,
    description: 'Main campus auditorium (Separate Area). Official seating capacity: 2,000.',
  },
  {
    id: 'HALL-002',
    originalName: 'Mini Auditorium',
    displayName: 'Media Mini Auditorium',
    category: 'Hall',
    block: 'Media Block',
    floor: '2nd Floor',
    location: 'Media Block',
    capacity: null,
    capacityLabel: '200–300',
    capacityMin: 200,
    capacityMax: 300,
    capacityProvisional: false,
    description: 'Mini Auditorium in Media Block, 2nd Floor. Capacity range: 200–300.',
  },
  {
    id: 'HALL-003',
    originalName: 'GB Seminar Hall 1',
    displayName: 'Golden Jubilee GB Seminar Hall 1',
    category: 'Hall',
    block: 'Golden Jubilee Block',
    floor: '4th Floor',
    location: 'Golden Jubilee Block',
    capacity: 250,
    capacityLabel: '250',
    capacityMin: 250,
    capacityMax: 250,
    capacityProvisional: false,
    description: 'GB Seminar Hall 1 in Golden Jubilee Block, 4th Floor. Capacity: 250.',
  },
  {
    id: 'HALL-004',
    originalName: 'GB Seminar Hall 2',
    displayName: 'Golden Jubilee GB Seminar Hall 2',
    category: 'Hall',
    block: 'Golden Jubilee Block',
    floor: '4th Floor',
    location: 'Golden Jubilee Block',
    capacity: 250,
    capacityLabel: '250',
    capacityMin: 250,
    capacityMax: 250,
    capacityProvisional: false,
    description: 'GB Seminar Hall 2 in Golden Jubilee Block, 4th Floor. Capacity: 250.',
  },
  {
    id: 'HALL-005',
    originalName: 'Preview Theatre',
    displayName: 'Media Preview Theatre',
    category: 'Hall',
    block: 'Media Block',
    floor: '1st Floor',
    location: 'Media Block',
    capacity: 100,
    capacityLabel: '100',
    capacityMin: 100,
    capacityMax: 100,
    capacityProvisional: false,
    description: 'Preview Theatre in Media Block, 1st Floor. Capacity: 100.',
  },
  {
    id: 'HALL-006',
    originalName: 'Conference Room',
    displayName: 'IT Conference Room',
    category: 'Hall',
    block: 'IT Block',
    floor: '3rd Floor',
    location: 'IT Block',
    capacity: null,
    capacityLabel: '30–50',
    capacityMin: 30,
    capacityMax: 50,
    capacityProvisional: false,
    description: 'Conference Room in IT Block, 3rd Floor. Capacity range: 30–50.',
  },
  {
    id: 'HALL-007',
    originalName: 'Multi Purpose Hall',
    displayName: 'Golden Jubilee Multi Purpose Hall',
    category: 'Hall',
    block: 'Golden Jubilee Block',
    floor: '4th Floor',
    location: 'Golden Jubilee Block',
    capacity: 100,
    capacityLabel: '100',
    capacityMin: 100,
    capacityMax: 100,
    capacityProvisional: false,
    description: 'Multi Purpose Hall in Golden Jubilee Block, 4th Floor. Capacity: 100.',
  },
  {
    id: 'HALL-008',
    originalName: 'GN Seminar Hall 1',
    displayName: 'Garden GN Seminar Hall 1',
    category: 'Hall',
    block: 'Garden Block',
    floor: '1st Floor',
    location: 'Garden Block',
    capacity: 250,
    capacityLabel: '250',
    capacityMin: 250,
    capacityMax: 250,
    capacityProvisional: false,
    description: 'GN Seminar Hall 1 in Garden Block, 1st Floor. Capacity: 250.',
  },
  {
    id: 'HALL-009',
    originalName: 'GN Seminar Hall 2',
    displayName: 'Garden GN Seminar Hall 2',
    category: 'Hall',
    block: 'Garden Block',
    floor: '2nd Floor',
    location: 'Garden Block',
    capacity: 250,
    capacityLabel: '250',
    capacityMin: 250,
    capacityMax: 250,
    capacityProvisional: false,
    description: 'GN Seminar Hall 2 in Garden Block, 2nd Floor. Capacity: 250.',
  },
] as const;

const RAW_CAMPUS_ROOM_AND_LAB_SEEDS: readonly CampusVenueSeed[] = [
  // ========================
  // IT BLOCK (14 Classrooms, 1 Lab)
  // ========================
  { id: 'RM-IT-M12', originalName: 'M12', displayName: 'IT M12', category: 'Classroom', block: 'IT Block', floor: '1st Floor', location: 'IT Block', description: 'IT Block · 1st Floor Classroom (M12)' },
  { id: 'RM-IT-M13', originalName: 'M13', displayName: 'IT M13', category: 'Classroom', block: 'IT Block', floor: '1st Floor', location: 'IT Block', description: 'IT Block · 1st Floor Classroom (M13)' },
  { id: 'RM-IT-M14', originalName: 'M14', displayName: 'IT M14', category: 'Classroom', block: 'IT Block', floor: '1st Floor', location: 'IT Block', description: 'IT Block · 1st Floor Classroom (M14)' },
  { id: 'RM-IT-M15', originalName: 'M15', displayName: 'IT M15', category: 'Classroom', block: 'IT Block', floor: '1st Floor', location: 'IT Block', description: 'IT Block · 1st Floor Classroom (M15)' },
  { id: 'RM-IT-M20', originalName: 'M20', displayName: 'IT M20', category: 'Classroom', block: 'IT Block', floor: '2nd Floor', location: 'IT Block', description: 'IT Block · 2nd Floor Classroom (M20)' },
  { id: 'RM-IT-M22', originalName: 'M22', displayName: 'IT M22', category: 'Classroom', block: 'IT Block', floor: '2nd Floor', location: 'IT Block', description: 'IT Block · 2nd Floor Classroom (M22)' },
  { id: 'RM-IT-ML1', originalName: 'ML1', displayName: 'IT ML1', category: 'Classroom', block: 'IT Block', floor: '2nd Floor', location: 'IT Block', description: 'IT Block · 2nd Floor Classroom (ML1)' },
  { id: 'RM-IT-MI2', originalName: 'MI2', displayName: 'IT MI2', category: 'Classroom', block: 'IT Block', floor: '2nd Floor', location: 'IT Block', description: 'IT Block · 2nd Floor Classroom (MI2)' },
  { id: 'RM-IT-MI4', originalName: 'MI4', displayName: 'IT MI4', category: 'Classroom', block: 'IT Block', floor: '2nd Floor', location: 'IT Block', description: 'IT Block · 2nd Floor Classroom (MI4)' },
  { id: 'RM-IT-M24', originalName: 'M24', displayName: 'IT M24', category: 'Classroom', block: 'IT Block', floor: '3rd Floor', location: 'IT Block', description: 'IT Block · 3rd Floor Classroom (M24)' },
  { id: 'RM-IT-M25', originalName: 'M25', displayName: 'IT M25', category: 'Classroom', block: 'IT Block', floor: '3rd Floor', location: 'IT Block', description: 'IT Block · 3rd Floor Classroom (M25)' },
  { id: 'RM-IT-M29', originalName: 'M29', displayName: 'IT M29', category: 'Classroom', block: 'IT Block', floor: '3rd Floor', location: 'IT Block', description: 'IT Block · 3rd Floor Classroom (M29)' },
  { id: 'RM-IT-M30', originalName: 'M30', displayName: 'IT M30', category: 'Classroom', block: 'IT Block', floor: '3rd Floor', location: 'IT Block', description: 'IT Block · 3rd Floor Classroom (M30)' },
  { id: 'RM-IT-M31', originalName: 'M31', displayName: 'IT M31', category: 'Classroom', block: 'IT Block', floor: '3rd Floor', location: 'IT Block', description: 'IT Block · 3rd Floor Classroom (M31)' },
  { id: 'LB-IT-M17', originalName: 'M17 (Computer Lab)', displayName: 'IT M17 Lab', category: 'Laboratory', block: 'IT Block', floor: '1st Floor', location: 'IT Block', description: 'IT Block · 1st Floor Computer Lab (M17 (Computer Lab))' },

  // ========================
  // SMART BLOCK (5 Classrooms, 4 Labs)
  // ========================
  { id: 'RM-SM-SB1', originalName: 'SB1', displayName: 'Smart SB1', category: 'Classroom', block: 'Smart Block', floor: 'Ground Floor', location: 'Smart Block', description: 'Smart Block · Ground Floor Classroom (SB1)' },
  { id: 'RM-SM-SB2', originalName: 'SB2', displayName: 'Smart SB2', category: 'Classroom', block: 'Smart Block', floor: 'Ground Floor', location: 'Smart Block', description: 'Smart Block · Ground Floor Classroom (SB2)' },
  { id: 'RM-SM-SB3', originalName: 'SB3', displayName: 'Smart SB3', category: 'Classroom', block: 'Smart Block', floor: 'Ground Floor', location: 'Smart Block', description: 'Smart Block · Ground Floor Classroom (SB3)' },
  { id: 'RM-SM-SB4', originalName: 'SB4', displayName: 'Smart SB4', category: 'Classroom', block: 'Smart Block', floor: '2nd Floor', location: 'Smart Block', description: 'Smart Block · 2nd Floor Classroom (SB4)' },
  { id: 'RM-SM-SB5', originalName: 'SB5', displayName: 'Smart SB5', category: 'Classroom', block: 'Smart Block', floor: '2nd Floor', location: 'Smart Block', description: 'Smart Block · 2nd Floor Classroom (SB5)' },
  { id: 'LB-SM-LAB1', originalName: 'SB LAB-I (Computer Lab)', displayName: 'Smart SB LAB-I Lab', category: 'Laboratory', block: 'Smart Block', floor: '1st Floor', location: 'Smart Block', description: 'Smart Block · 1st Floor Computer Lab (SB LAB-I (Computer Lab))' },
  { id: 'LB-SM-LAB2', originalName: 'SB LAB-II (Computer Lab)', displayName: 'Smart SB LAB-II Lab', category: 'Laboratory', block: 'Smart Block', floor: '1st Floor', location: 'Smart Block', description: 'Smart Block · 1st Floor Computer Lab (SB LAB-II (Computer Lab))' },
  { id: 'LB-SM-LAB3', originalName: 'SB LAB-III (Computer Lab)', displayName: 'Smart SB LAB-III Lab', category: 'Laboratory', block: 'Smart Block', floor: '2nd Floor', location: 'Smart Block', description: 'Smart Block · 2nd Floor Computer Lab (SB LAB-III (Computer Lab))' },
  { id: 'LB-SM-LAB4', originalName: 'SB LAB-IV (Computer Lab)', displayName: 'Smart SB LAB-IV Lab', category: 'Laboratory', block: 'Smart Block', floor: '3rd Floor', location: 'Smart Block', description: 'Smart Block · 3rd Floor Computer Lab (SB LAB-IV (Computer Lab))' },

  // ========================
  // DAY BLOCK (32 Classrooms, 4 Labs)
  // ========================
  { id: 'RM-DB-1', originalName: '1', displayName: 'Day 1', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (1)' },
  { id: 'RM-DB-4', originalName: '4', displayName: 'Day 4', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (4)' },
  { id: 'RM-DB-5', originalName: '5', displayName: 'Day 5', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (5)' },
  { id: 'RM-DB-6', originalName: '6', displayName: 'Day 6', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (6)' },
  { id: 'RM-DB-L2', originalName: 'L2', displayName: 'Day L2', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (L2)' },
  { id: 'RM-DB-L3', originalName: 'L3', displayName: 'Day L3', category: 'Classroom', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Classroom (L3)' },
  { id: 'RM-DB-D1', originalName: 'D1', displayName: 'Day D1', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (D1)' },
  { id: 'RM-DB-D2', originalName: 'D2', displayName: 'Day D2', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (D2)' },
  { id: 'RM-DB-D3', originalName: 'D3', displayName: 'Day D3', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (D3)' },
  { id: 'RM-DB-8', originalName: '8', displayName: 'Day 8', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (8)' },
  { id: 'RM-DB-9', originalName: '9', displayName: 'Day 9', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (9)' },
  { id: 'RM-DB-10', originalName: '10', displayName: 'Day 10', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (10)' },
  { id: 'RM-DB-11', originalName: '11', displayName: 'Day 11', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (11)' },
  { id: 'RM-DB-15', originalName: '15', displayName: 'Day 15', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (15)' },
  { id: 'RM-DB-18', originalName: '18', displayName: 'Day 18', category: 'Classroom', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Classroom (18)' },
  { id: 'RM-DB-19', originalName: '19', displayName: 'Day 19', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (19)' },
  { id: 'RM-DB-20', originalName: '20', displayName: 'Day 20', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (20)' },
  { id: 'RM-DB-21', originalName: '21', displayName: 'Day 21', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (21)' },
  { id: 'RM-DB-22', originalName: '22', displayName: 'Day 22', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (22)' },
  { id: 'RM-DB-23', originalName: '23', displayName: 'Day 23', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (23)' },
  { id: 'RM-DB-24', originalName: '24', displayName: 'Day 24', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (24)' },
  { id: 'RM-DB-26', originalName: '26', displayName: 'Day 26', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (26)' },
  { id: 'RM-DB-27', originalName: '27', displayName: 'Day 27', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (27)' },
  { id: 'RM-DB-28', originalName: '28', displayName: 'Day 28', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (28)' },
  { id: 'RM-DB-29', originalName: '29', displayName: 'Day 29', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (29)' },
  { id: 'RM-DB-30', originalName: '30', displayName: 'Day 30', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (30)' },
  { id: 'RM-DB-31', originalName: '31', displayName: 'Day 31', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (31)' },
  { id: 'RM-DB-32', originalName: '32', displayName: 'Day 32', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (32)' },
  { id: 'RM-DB-34', originalName: '34', displayName: 'Day 34', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (34)' },
  { id: 'RM-DB-35', originalName: '35', displayName: 'Day 35', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (35)' },
  { id: 'RM-DB-36', originalName: '36', displayName: 'Day 36', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (36)' },
  { id: 'RM-DB-37', originalName: '37', displayName: 'Day 37', category: 'Classroom', block: 'Day Block', floor: '2nd Floor', location: 'Day Block', description: 'Day Block · 2nd Floor Classroom (37)' },
  { id: 'LB-DB-PHY', originalName: 'Physics Lab', displayName: 'Day Physics Lab', category: 'Laboratory', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Physics Lab' },
  { id: 'LB-DB-CHM', originalName: 'Chemistry Lab', displayName: 'Day Chemistry Lab', category: 'Laboratory', block: 'Day Block', floor: 'Ground Floor', location: 'Day Block', description: 'Day Block · Ground Floor Chemistry Lab' },
  { id: 'LB-DB-13', originalName: '13 - Day Lab I (Computer Lab)', displayName: 'Day 13 - Day Lab I', category: 'Laboratory', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Computer Lab (13 - Day Lab I (Computer Lab))' },
  { id: 'LB-DB-14', originalName: '14 - Day Lab II (Computer Lab)', displayName: 'Day 14 - Day Lab II', category: 'Laboratory', block: 'Day Block', floor: '1st Floor', location: 'Day Block', description: 'Day Block · 1st Floor Computer Lab (14 - Day Lab II (Computer Lab))' },

  // ========================
  // EVENING BLOCK (17 Classrooms, 0 Labs, 0 Halls)
  // ========================
  { id: 'RM-EB-38', originalName: '38', displayName: 'Evening 38', category: 'Classroom', block: 'Evening Block', floor: 'Ground Floor', location: 'Evening Block', description: 'Evening Block · Ground Floor Classroom (38)' },
  { id: 'RM-EB-39', originalName: '39', displayName: 'Evening 39', category: 'Classroom', block: 'Evening Block', floor: 'Ground Floor', location: 'Evening Block', description: 'Evening Block · Ground Floor Classroom (39)' },
  { id: 'RM-EB-44', originalName: '44', displayName: 'Evening 44', category: 'Classroom', block: 'Evening Block', floor: '1st Floor', location: 'Evening Block', description: 'Evening Block · 1st Floor Classroom (44)' },
  { id: 'RM-EB-45', originalName: '45', displayName: 'Evening 45', category: 'Classroom', block: 'Evening Block', floor: '1st Floor', location: 'Evening Block', description: 'Evening Block · 1st Floor Classroom (45)' },
  { id: 'RM-EB-46', originalName: '46', displayName: 'Evening 46', category: 'Classroom', block: 'Evening Block', floor: '1st Floor', location: 'Evening Block', description: 'Evening Block · 1st Floor Classroom (46)' },
  { id: 'RM-EB-47', originalName: '47', displayName: 'Evening 47', category: 'Classroom', block: 'Evening Block', floor: '1st Floor', location: 'Evening Block', description: 'Evening Block · 1st Floor Classroom (47)' },
  { id: 'RM-EB-49', originalName: '49', displayName: 'Evening 49', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (49)' },
  { id: 'RM-EB-50', originalName: '50', displayName: 'Evening 50', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (50)' },
  { id: 'RM-EB-51', originalName: '51', displayName: 'Evening 51', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (51)' },
  { id: 'RM-EB-52', originalName: '52', displayName: 'Evening 52', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (52)' },
  { id: 'RM-EB-53', originalName: '53', displayName: 'Evening 53', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (53)' },
  { id: 'RM-EB-54', originalName: '54', displayName: 'Evening 54', category: 'Classroom', block: 'Evening Block', floor: '2nd Floor', location: 'Evening Block', description: 'Evening Block · 2nd Floor Classroom (54)' },
  { id: 'RM-EB-55', originalName: '55', displayName: 'Evening 55', category: 'Classroom', block: 'Evening Block', floor: '3rd Floor', location: 'Evening Block', description: 'Evening Block · 3rd Floor Classroom (55)' },
  { id: 'RM-EB-56', originalName: '56', displayName: 'Evening 56', category: 'Classroom', block: 'Evening Block', floor: '3rd Floor', location: 'Evening Block', description: 'Evening Block · 3rd Floor Classroom (56)' },
  { id: 'RM-EB-57', originalName: '57', displayName: 'Evening 57', category: 'Classroom', block: 'Evening Block', floor: '3rd Floor', location: 'Evening Block', description: 'Evening Block · 3rd Floor Classroom (57)' },
  { id: 'RM-EB-58', originalName: '58', displayName: 'Evening 58', category: 'Classroom', block: 'Evening Block', floor: '3rd Floor', location: 'Evening Block', description: 'Evening Block · 3rd Floor Classroom (58)' },
  { id: 'RM-EB-59', originalName: '59', displayName: 'Evening 59', category: 'Classroom', block: 'Evening Block', floor: '3rd Floor', location: 'Evening Block', description: 'Evening Block · 3rd Floor Classroom (59)' },

  // ========================
  // GOLDEN JUBILEE BLOCK (3 Classrooms, 7 Labs)
  // ========================
  { id: 'RM-GJ-GB1', originalName: 'GB1', displayName: 'Golden Jubilee GB1', category: 'Classroom', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Classroom (GB1)' },
  { id: 'RM-GJ-GB2', originalName: 'GB2', displayName: 'Golden Jubilee GB2', category: 'Classroom', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Classroom (GB2)' },
  { id: 'RM-GJ-GB3', originalName: 'GB3', displayName: 'Golden Jubilee GB3', category: 'Classroom', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Classroom (GB3)' },
  { id: 'LB-GJ-RES', originalName: 'Research Lab', displayName: 'Golden Jubilee Research Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '1st Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 1st Floor Research Lab' },
  { id: 'LB-GJ-INV', originalName: 'Investment Lab', displayName: 'Golden Jubilee Investment Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '1st Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 1st Floor Investment Lab' },
  { id: 'LB-GJ-GB1', originalName: 'GB-I Lab (Computer Lab)', displayName: 'Golden Jubilee GB-I Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '2nd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 2nd Floor Computer Lab (GB-I Lab (Computer Lab))' },
  { id: 'LB-GJ-GB2', originalName: 'GB-II Lab (Computer Lab)', displayName: 'Golden Jubilee GB-II Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Computer Lab (GB-II Lab (Computer Lab))' },
  { id: 'LB-GJ-GB3', originalName: 'GB-III Lab (Computer Lab)', displayName: 'Golden Jubilee GB-III Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Computer Lab (GB-III Lab (Computer Lab))' },
  { id: 'LB-GJ-GB4', originalName: 'GB-IV Lab (Computer Lab)', displayName: 'Golden Jubilee GB-IV Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Computer Lab (GB-IV Lab (Computer Lab))' },
  { id: 'LB-GJ-GB5', originalName: 'GB-V Lab (Computer Lab)', displayName: 'Golden Jubilee GB-V Lab', category: 'Laboratory', block: 'Golden Jubilee Block', floor: '3rd Floor', location: 'Golden Jubilee Block', description: 'Golden Jubilee Block · 3rd Floor Computer Lab (GB-V Lab (Computer Lab))' },

  // ========================
  // AUTONOMOUS BLOCK (4 Classrooms, 6 Labs)
  // ========================
  { id: 'RM-AU-A2', originalName: 'A2', displayName: 'Autonomous A2', category: 'Classroom', block: 'Autonomous Block', floor: '3rd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 3rd Floor Classroom (A2)' },
  { id: 'RM-AU-A3', originalName: 'A3', displayName: 'Autonomous A3', category: 'Classroom', block: 'Autonomous Block', floor: '3rd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 3rd Floor Classroom (A3)' },
  { id: 'RM-AU-A4', originalName: 'A4', displayName: 'Autonomous A4', category: 'Classroom', block: 'Autonomous Block', floor: '3rd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 3rd Floor Classroom (A4)' },
  { id: 'RM-AU-A5', originalName: 'A5', displayName: 'Autonomous A5', category: 'Classroom', block: 'Autonomous Block', floor: '3rd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 3rd Floor Classroom (A5)' },
  { id: 'LB-AU-COMP', originalName: 'Autonomous Computer Lab', displayName: 'Autonomous Computer Lab', category: 'Laboratory', block: 'Autonomous Block', floor: '1st Floor', location: 'Autonomous Block', description: 'Autonomous Block · 1st Floor Autonomous Computer Lab' },
  { id: 'LB-AU-ZOO', originalName: 'Zoology Lab', displayName: 'Autonomous Zoology Lab', category: 'Laboratory', block: 'Autonomous Block', floor: '2nd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 2nd Floor Zoology Lab' },
  { id: 'LB-AU-PBB', originalName: 'Plant Biology & Biotechnology Lab', displayName: 'Autonomous Plant Biology & Biotechnology Lab', category: 'Laboratory', block: 'Autonomous Block', floor: '2nd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 2nd Floor Plant Biology & Biotechnology Lab' },
  { id: 'LB-AU-INST', originalName: 'INTRUMENTATION ROOM', displayName: 'Autonomous INTRUMENTATION ROOM Lab', category: 'Laboratory', block: 'Autonomous Block', floor: '2nd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 2nd Floor INTRUMENTATION ROOM' },
  { id: 'LB-AU-ALGO', originalName: 'ALGO OGY LAB', displayName: 'Autonomous ALGO OGY LAB', category: 'Laboratory', block: 'Autonomous Block', floor: '2nd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 2nd Floor ALGO OGY LAB' },
  { id: 'LB-AU-PTC', originalName: 'Plant Tissue Culture Lab', displayName: 'Autonomous Plant Tissue Culture Lab', category: 'Laboratory', block: 'Autonomous Block', floor: '2nd Floor', location: 'Autonomous Block', description: 'Autonomous Block · 2nd Floor Plant Tissue Culture Lab' },

  // ========================
  // GARDEN BLOCK (17 Classrooms, 2 Labs)
  // ========================
  { id: 'RM-GN-A1', originalName: 'A1', displayName: 'Garden A1', category: 'Classroom', block: 'Garden Block', floor: '1st Floor', location: 'Garden Block', description: 'Garden Block · 1st Floor Classroom (A1)' },
  { id: 'RM-GN-A2', originalName: 'A2', displayName: 'Garden A2', category: 'Classroom', block: 'Garden Block', floor: '1st Floor', location: 'Garden Block', description: 'Garden Block · 1st Floor Classroom (A2)' },
  { id: 'RM-GN-A3', originalName: 'A3', displayName: 'Garden A3', category: 'Classroom', block: 'Garden Block', floor: '1st Floor', location: 'Garden Block', description: 'Garden Block · 1st Floor Classroom (A3)' },
  { id: 'RM-GN-A4', originalName: 'A4', displayName: 'Garden A4', category: 'Classroom', block: 'Garden Block', floor: '1st Floor', location: 'Garden Block', description: 'Garden Block · 1st Floor Classroom (A4)' },
  { id: 'RM-GN-B1', originalName: 'B1', displayName: 'Garden B1', category: 'Classroom', block: 'Garden Block', floor: '2nd Floor', location: 'Garden Block', description: 'Garden Block · 2nd Floor Classroom (B1)' },
  { id: 'RM-GN-B2', originalName: 'B2', displayName: 'Garden B2', category: 'Classroom', block: 'Garden Block', floor: '2nd Floor', location: 'Garden Block', description: 'Garden Block · 2nd Floor Classroom (B2)' },
  { id: 'RM-GN-B3', originalName: 'B3', displayName: 'Garden B3', category: 'Classroom', block: 'Garden Block', floor: '2nd Floor', location: 'Garden Block', description: 'Garden Block · 2nd Floor Classroom (B3)' },
  { id: 'RM-GN-B4', originalName: 'B4', displayName: 'Garden B4', category: 'Classroom', block: 'Garden Block', floor: '2nd Floor', location: 'Garden Block', description: 'Garden Block · 2nd Floor Classroom (B4)' },
  { id: 'RM-GN-C1', originalName: 'C1', displayName: 'Garden C1', category: 'Classroom', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Classroom (C1)' },
  { id: 'RM-GN-C2', originalName: 'C2', displayName: 'Garden C2', category: 'Classroom', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Classroom (C2)' },
  { id: 'RM-GN-C3', originalName: 'C3', displayName: 'Garden C3', category: 'Classroom', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Classroom (C3)' },
  { id: 'RM-GN-C4', originalName: 'C4', displayName: 'Garden C4', category: 'Classroom', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Classroom (C4)' },
  { id: 'RM-GN-D5', originalName: 'D5', displayName: 'Garden D5', category: 'Classroom', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Classroom (D5)' },
  { id: 'RM-GN-D1', originalName: 'D1', displayName: 'Garden D1', category: 'Classroom', block: 'Garden Block', floor: '4th Floor', location: 'Garden Block', description: 'Garden Block · 4th Floor Classroom (D1)' },
  { id: 'RM-GN-D2', originalName: 'D2', displayName: 'Garden D2', category: 'Classroom', block: 'Garden Block', floor: '4th Floor', location: 'Garden Block', description: 'Garden Block · 4th Floor Classroom (D2)' },
  { id: 'RM-GN-D3', originalName: 'D3', displayName: 'Garden D3', category: 'Classroom', block: 'Garden Block', floor: '4th Floor', location: 'Garden Block', description: 'Garden Block · 4th Floor Classroom (D3)' },
  { id: 'RM-GN-D4', originalName: 'D4', displayName: 'Garden D4', category: 'Classroom', block: 'Garden Block', floor: '4th Floor', location: 'Garden Block', description: 'Garden Block · 4th Floor Classroom (D4)' },
  { id: 'LB-GN-LAB1', originalName: 'GN LAB 1 (Computer Lab)', displayName: 'Garden GN LAB 1 Lab', category: 'Laboratory', block: 'Garden Block', floor: '3rd Floor', location: 'Garden Block', description: 'Garden Block · 3rd Floor Computer Lab (GN LAB 1 (Computer Lab))' },
  { id: 'LB-GN-LAB2', originalName: 'GN LAB 2 (Computer Lab)', displayName: 'Garden GN LAB 2 Lab', category: 'Laboratory', block: 'Garden Block', floor: '4th Floor', location: 'Garden Block', description: 'Garden Block · 4th Floor Computer Lab (GN LAB 2 (Computer Lab))' },

  // ========================
  // MEDIA BLOCK (10 Classrooms, 8 Labs)
  // ========================
  { id: 'RM-MB-V2', originalName: 'V2', displayName: 'Media V2', category: 'Classroom', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor Classroom (V2)' },
  { id: 'RM-MB-V3', originalName: 'V3', displayName: 'Media V3', category: 'Classroom', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor Classroom (V3)' },
  { id: 'RM-MB-C2', originalName: 'C2', displayName: 'Media C2', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C2)' },
  { id: 'RM-MB-C3', originalName: 'C3', displayName: 'Media C3', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C3)' },
  { id: 'RM-MB-C4', originalName: 'C4', displayName: 'Media C4', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C4)' },
  { id: 'RM-MB-C5', originalName: 'C5', displayName: 'Media C5', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C5)' },
  { id: 'RM-MB-C6', originalName: 'C6', displayName: 'Media C6', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C6)' },
  { id: 'RM-MB-C7', originalName: 'C7', displayName: 'Media C7', category: 'Classroom', block: 'Media Block', floor: '2nd Floor', location: 'Media Block', description: 'Media Block · 2nd Floor Classroom (C7)' },
  { id: 'RM-MB-N1', originalName: 'N1', displayName: 'Media N1', category: 'Classroom', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Classroom (N1)' },
  { id: 'RM-MB-N2', originalName: 'N2', displayName: 'Media N2', category: 'Classroom', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Classroom (N2)' },
  { id: 'LB-MB-COMP', originalName: 'Computer Lab', displayName: 'Media Computer Lab', category: 'Laboratory', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor Computer Lab' },
  { id: 'LB-MB-EDIT', originalName: 'Edit Room', displayName: 'Media Edit Room Lab', category: 'Laboratory', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor Edit Room' },
  { id: 'LB-MB-PHOTO', originalName: 'Photography Lab', displayName: 'Media Photography Lab', category: 'Laboratory', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor Photography Lab' },
  { id: 'LB-MB-TVP', originalName: 'TVP Studio', displayName: 'Media TVP Studio Lab', category: 'Laboratory', block: 'Media Block', floor: '1st Floor', location: 'Media Block', description: 'Media Block · 1st Floor TVP Studio' },
  { id: 'LB-MB-LAB1', originalName: 'Lab-1', displayName: 'Media Lab-1', category: 'Laboratory', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Lab-1' },
  { id: 'LB-MB-LAB2', originalName: 'Lab-2', displayName: 'Media Lab-2', category: 'Laboratory', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Lab-2' },
  { id: 'LB-MB-LAB3', originalName: 'Lab-3', displayName: 'Media Lab-3', category: 'Laboratory', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Lab-3' },
  { id: 'LB-MB-LAB4', originalName: 'Lab-4', displayName: 'Media Lab-4', category: 'Laboratory', block: 'Media Block', floor: '3rd Floor', location: 'Media Block', description: 'Media Block · 3rd Floor Lab-4' },
];

export const CAMPUS_ROOM_AND_LAB_SEEDS: readonly CampusVenueSeed[] = RAW_CAMPUS_ROOM_AND_LAB_SEEDS.map((seed) => {
  const provisionalCapacity = getDeterministicProvisionalCapacity(seed.id);
  return {
    ...seed,
    capacity: provisionalCapacity,
    capacityLabel: `${provisionalCapacity} (Estimated / Provisional)`,
    capacityMin: provisionalCapacity,
    capacityMax: provisionalCapacity,
    capacityProvisional: true,
    facilities: { ...DEFAULT_PROVISIONAL_ROOM_FACILITIES },
  };
});

export const LEGACY_PLACEHOLDER_ROOM_IDS = [
  'RM-IT-1',
  'RM-IT-2',
  'RM-IT-L1',
  'RM-EB-1',
  'RM-EB-L1',
  'RM-EB-L2',
  'RM-GB-1',
  'RM-AB-1',
  'RM-DB-1',
  'RM-MB-1',
  'RM-GJB-1',
] as const;
