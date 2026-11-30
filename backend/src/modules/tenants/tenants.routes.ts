import { Router } from 'express';
import { body } from 'express-validator';
import { authMiddleware } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/roles';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import * as tenantsController from './tenants.controller';

const router = Router();

// Public SaaS endpoints
router.get('/plans', asyncHandler(tenantsController.listPublicPlans));
router.get('/resolve/:slug', asyncHandler(tenantsController.resolveClinicBySlug));
router.post(
  '/register',
  validate([
    body('clinicName').trim().isLength({ min: 2, max: 200 }).withMessage('Clinic name is required'),
    body('adminFullName').trim().notEmpty().withMessage('Admin full name is required'),
    body('adminEmail').isEmail().normalizeEmail().withMessage('Valid admin email is required'),
    body('adminPassword').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('clinicSlug').optional().trim().isLength({ min: 2, max: 60 }),
    body('planSlug').optional().isString(),
    body('currency').optional().isLength({ min: 3, max: 3 }),
    body('timezone').optional().isString(),
  ]),
  asyncHandler(tenantsController.registerClinic)
);

// Authenticated tenant workspace endpoints
router.get('/current', authMiddleware, asyncHandler(tenantsController.getCurrentTenant));
router.patch(
  '/current',
  authMiddleware,
  requireAdmin,
  validate([
    body('name').optional().trim().isLength({ min: 2, max: 200 }),
    body('currency').optional().isLength({ min: 3, max: 3 }),
    body('timezone').optional().isString(),
    body('contactEmail').optional({ nullable: true }).isString(),
    body('contactPhone').optional({ nullable: true }).isString(),
    body('logoUrl').optional({ nullable: true }).isString(),
    body('primaryColor').optional({ nullable: true }).isString(),
  ]),
  asyncHandler(tenantsController.updateCurrentTenant)
);

export default router;
