import { Router } from 'express';
import { query } from 'express-validator';
import { authMiddleware } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/asyncHandler';
import { validate } from '../../middleware/validate';
import * as auditController from './audit.controller';

const router = Router();
router.use(authMiddleware);

router.get(
  '/',
  validate([
    query('module').optional().isString(),
    query('entityType').optional().isString(),
    query('entityId').optional().isUUID(),
    query('q').optional().isString(),
    query('limit').optional().isInt({ min: 1, max: 100 }),
    query('offset').optional().isInt({ min: 0 }),
  ]),
  asyncHandler(auditController.list)
);

export default router;
