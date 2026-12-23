import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { LovService } from '../services/lov.service';

/** Only logged-in users get in; only screens their profile allows. */
export const authGuard: CanActivateFn = async (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const lov = inject(LovService);
  const me = await auth.ensureLoaded();
  if (!me) return router.createUrlTree(['/login']);
  // dropdown lists come from the list master; load them once per login
  await lov.ensureLoaded();
  if (me.mustChangePassword && !state.url.startsWith('/change-password')) {
    return router.createUrlTree(['/change-password']);
  }
  const entity = route.paramMap.get('entity') || route.routeConfig?.path?.replace(/^m\//, '');
  if (route.routeConfig?.path?.startsWith('m/') && entity && !auth.canOpen(entity)) {
    return router.createUrlTree(['/dashboard'], { queryParams: { denied: entity } });
  }
  return true;
};

export const loginGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router); // must be taken before any await
  const me = await auth.ensureLoaded();
  return me ? router.createUrlTree(['/dashboard']) : true;
};
