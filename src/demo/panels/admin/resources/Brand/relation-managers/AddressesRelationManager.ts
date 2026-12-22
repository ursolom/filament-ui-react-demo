/** Addresses relation manager for Brands (morphToMany). */

import { addressesManager } from '../../shared/addresses-relation-manager';
import { type RelationManagerDef } from '../../../../../types';

export const brandAddressesRelationManager: RelationManagerDef = addressesManager('brands');
