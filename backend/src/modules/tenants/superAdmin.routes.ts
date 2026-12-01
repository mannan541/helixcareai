import { Router } from 'express';
import { body } from 'express-validator';
import { authMiddleware } from '../../middleware/auth';
import { requireSuperAdmin } from '../../middleware/roles';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import * as tenantsController from './tenants.controller';

const router = Router();

router.use(authMiddleware, requireSuperAdmin);

router.get('/overview', asyncHandler(tenantsController.superAdminOverview));
router.get('/tenants', asyncHandler(tenantsController.superAdminListTenants));
router.post(
  '/tenants',
  validate([
    body('clinicName').trim().isLength({ min: 2, max: 200 }),
    body('adminFullName').trim().notEmpty(),
    body('adminEmail').isEmail().normalizeEmail(),
    body('adminPassword').isLength({ min: 8 }),
    body('contactPhone').optional({ nullable: true }).isString(),
    body('planSlug').optional().isString(),
    body('status').optional().isIn(['trial', 'active']),
    body('enabledModules').optional({ nullable: true }).isArray(),
    body('accessExpiresAt').optional({ nullable: true }).isISO8601(),
    body('accessDurationDays').optional({ nullable: true }).isInt({ min: 1 }),
    body('bandwidthLimitMb').optional({ nullable: true }).isInt({ min: 1 }),
  ]),
  asyncHandler(tenantsController.superAdminCreateTenant)
);
router.patch(
  '/tenants/:id',
  validate([
    body('name').optional().trim().isLength({ min: 2, max: 200 }),
    body('status').optional().isIn(['trial', 'active', 'past_due', 'suspended', 'cancelled']),
    body('planId').optional({ nullable: true }).isUUID(),
    body('currency').optional().isLength({ min: 3, max: 3 }),
    body('enabledModules').optional({ nullable: true }).isArray(),
    body('accessExpiresAt').optional({ nullable: true }).isISO8601(),
    body('accessDurationDays').optional({ nullable: true }).isInt({ min: 1 }),
    body('bandwidthLimitMb').optional({ nullable: true }).isInt({ min: 1 }),
  ]),
  asyncHandler(tenantsController.superAdminUpdateTenant)
);

router.get('/plans', asyncHandler(tenantsController.superAdminListPlans));
router.post(
  '/plans',
  validate([
    body('slug').trim().notEmpty(),
    body('name').trim().notEmpty(),
    body('priceMonthlyCents').isInt({ min: 0 }),
  ]),
  asyncHandler(tenantsController.superAdminCreatePlan)
);
router.patch('/plans/:id', asyncHandler(tenantsController.superAdminUpdatePlan));

export default router;
