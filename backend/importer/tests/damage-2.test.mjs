// Part 2 of 3 of the damage tests (RC-IMP-04); see damage.mjs.
import { damageTests, planTables } from './damage.mjs'

damageTests('plan', planTables.filter(name => ['activity', 'activity_copy_provenance'].includes(name)))
