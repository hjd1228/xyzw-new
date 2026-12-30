import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RoleSummary } from "@xyzw/contracts";
import { ApiClientError } from "@/lib/api-client";
import { useRoleResourcesQuery } from "@/features/game/api";
import {
  pickLatestResourceSnapshot,
  readCachedRoleResources,
  writeCachedRoleResources,
} from "@/features/tokens/roleResourceCache";
import {
  executeResourceRefresh,
  type RefreshCoordinatorState,
} from "@/features/tokens/resourceRefreshDiff";

interface UseRoleResourceRefreshOptions {
  role: Pick<RoleSummary, "id" | "lastResources">;
  autoRefresh?: boolean;
  onSuccessAfterDiff?: () => Promise<void> | void;
}

/**
 * Refreshes live inventory on entry when requested by a visible panel.
 * - Captures visible snapshot BEFORE `refetch()` so cache writes in `queryFn` never erase the diff.
 * - Guards against double-clicks and role switches.
 */
export function useRoleResourceRefresh({
  role,
  autoRefresh = false,
  onSuccessAfterDiff,
}: UseRoleResourceRefreshOptions) {
  const resourcesQuery = useRoleResourcesQuery(role.id, false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshState, setRefreshState] = useState<RefreshCoordinatorState>({
    status: "idle",
    roleId: role.id,
    diff: null,
    errorMessage: null,
  });

  const activeRoleIdRef = useRef(role.id);
  const inFlightRef = useRef(false);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const onSuccessRef = useRef(onSuccessAfterDiff);
  onSuccessRef.current = onSuccessAfterDiff;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeRoleIdRef.current = role.id;
    seqRef.current += 1;
    inFlightRef.current = false;
    setRefreshing(false);
    setRefreshState({
      status: "idle",
      roleId: role.id,
      diff: null,
      errorMessage: null,
    });
  }, [role.id]);

  useEffect(() => {
    if (role.lastResources) {
      writeCachedRoleResources(role.id, role.lastResources);
    }
  }, [role.id, role.lastResources]);

  const cachedResources = useMemo(
    () => readCachedRoleResources(role.id),
    [role.id, resourcesQuery.dataUpdatedAt, role.lastResources]
  );

  const effectiveResources = useMemo(
    () =>
      pickLatestResourceSnapshot(
        resourcesQuery.data,
        role.lastResources,
        cachedResources
      ),
    [resourcesQuery.data, role.lastResources, cachedResources]
  );

  const effectiveResourcesRef = useRef(effectiveResources);
  effectiveResourcesRef.current = effectiveResources;

  const refetchRef = useRef(resourcesQuery.refetch);
  refetchRef.current = resourcesQuery.refetch;
  const isFetchingRef = useRef(resourcesQuery.isFetching);
  isFetchingRef.current = resourcesQuery.isFetching;

  const handleRefresh = useCallback(async () => {
    await executeResourceRefresh({
      getActiveRoleId: () => activeRoleIdRef.current,
      isInFlight: () => inFlightRef.current || isFetchingRef.current,
      setInFlight: (value) => {
        inFlightRef.current = value;
        if (mountedRef.current) setRefreshing(value);
      },
      nextSequence: () => {
        seqRef.current += 1;
        return seqRef.current;
      },
      isCurrentSequence: (seq) => mountedRef.current && seqRef.current === seq,
      getPreviousSnapshot: () => effectiveResourcesRef.current,
      fetchResources: async () => {
        const res = await refetchRef.current({ cancelRefetch: false });
        if (res.isError) {
          return { error: res.error };
        }
        return { data: res.data };
      },
      onResult: (nextState) => {
        if (mountedRef.current) {
          setRefreshState(nextState);
        }
      },
      onSuccessAfterDiff: async () => {
        if (onSuccessRef.current) {
          await onSuccessRef.current();
        }
      },
      formatError: (error) =>
        error instanceof ApiClientError
          ? error.message
          : "同步角色资源失败，请确认游戏服连接或角色凭证有效。",
    });
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    // Effects can be mounted again in StrictMode before the first request starts.
    const timer = window.setTimeout(() => void handleRefresh(), 0);
    return () => window.clearTimeout(timer);
  }, [autoRefresh, role.id, handleRefresh]);

  const currentRefreshState =
    refreshState.roleId === role.id
      ? refreshState
      : {
          status: "idle" as const,
          roleId: role.id,
          diff: null,
          errorMessage: null,
        };

  return {
    resourcesQuery,
    effectiveResources,
    isRefreshing: refreshing || resourcesQuery.isFetching,
    refreshState: currentRefreshState,
    refreshDiff:
      currentRefreshState.status === "success"
        ? currentRefreshState.diff
        : null,
    refreshError:
      currentRefreshState.status === "error"
        ? currentRefreshState.errorMessage
        : null,
    handleRefresh,
  };
}
