/** Addresses relation manager for Customers (morphToMany). */

import { addressesManager } from '../../shared/addresses-relation-manager';
import { type RelationManagerDef } from '../../../../../types';

export const customerAddressesRelationManager: RelationManagerDef = addressesManager('customers');
