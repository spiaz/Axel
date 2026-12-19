// Part 3 of 3 of the damage tests (RC-IMP-04); see damage.mjs.
import { damageTests, planTables, archivalTables } from './damage.mjs'

damageTests('plan', planTables.filter(name => !['activity_version', 'template_item', 'activity', 'activity_copy_provenance'].includes(name)))
damageTests('archival', archivalTables)
