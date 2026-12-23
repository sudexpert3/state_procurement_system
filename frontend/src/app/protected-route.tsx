import { Navigate, Outlet, redirect } from "react-router";

import { useCurrentUser } from "@/services/auth";
import { getAccessToken } from "@/shared/api/auth-tokens";
import { Button } from "@/shared/components/ui/button";
import { ROUTES } from "@/shared/model/routes";

export const ProtectedRoute = () => {
  const { data: user, isError, refetch } = useCurrentUser();
  if (!getAccessToken()) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }
  if (!user) {
    return (
      <main className="flex grow flex-col items-center justify-center gap-3">
        <p role="status">
          {isError ? "Не удалось загрузить профиль" : "Загрузка профиля…"}
        </p>
        {isError && <Button onClick={() => void refetch()}>Повторить</Button>}
      </main>
    );
  }
  return <Outlet />;
};

export const protectedLoader = () => {
  if (!getAccessToken()) {
    return redirect(ROUTES.LOGIN);
  }
  return null;
};
