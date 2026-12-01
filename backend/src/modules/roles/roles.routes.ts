import { Router } from 'express';
import { body, param } from 'express-validator';
import { authMiddleware } from '../../middleware/auth';
import { requireAdmin } from '../../middleware/roles';
import { requireModule } from '../../middleware/permissions';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import * as rolesController from './roles.controller';

const router = Router();

router.use(authMiddleware);

// Any authenticated user can read the module catalog
router.get('/modules', asyncHandler(rolesController.listModules));

// Role management endpoints require clinic admin (or super_admin) + roles module enabled
router.use(requireAdmin, requireModule('roles'));

router.get('/', asyncHandler(rolesController.listRoles));

router.post(
  '/',
  validate([
    body('name').trim().isLength({ min: 2, max: 120 }).withMessage('Role name is required'),
    body('description').optional({ nullable: true }).isString(),
    body('baseRole').optional().isIn(['admin', 'therapist', 'parent']),
    body('permissions').isObject().withMessage('Permissions map is required'),
  ]),
  asyncHandler(rolesController.createRole)
);

router.patch(
  '/:id',
  validate([
    param('id').isUUID(),
    body('name').optional().trim().isLength({ min: 2, max: 120 }),
    body('description').optional({ nullable: true }).isString(),
    body('baseRole').optional().isIn(['admin', 'therapist', 'parent']),
    body('permissions').optional().isObject(),
  ]),
  asyncHandler(rolesController.updateRole)
);

router.delete(
  '/:id',
  validate([param('id').isUUID()]),
  asyncHandler(rolesController.deleteRole)
);

router.post(
  '/:id/assign',
  validate([
    param('id').isUUID(),
    body('userIds').isArray().withMessage('userIds must be an array'),
    body('userIds.*').optional().isUUID(),
    body('mode').optional().isIn(['add', 'replace']),
  ]),
  asyncHandler(rolesController.assignRoleToUsers)
);

router.delete(
  '/users/:userId',
  validate([param('userId').isUUID()]),
  asyncHandler(rolesController.unassignRoleFromUser)
);

export default router;
