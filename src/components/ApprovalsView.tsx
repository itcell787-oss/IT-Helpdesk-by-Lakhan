import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  CheckCircle,
  XCircle,
  Trash2,
  Search,
  CheckSquare,
  Square,
  Clock,
  X,
} from 'lucide-react';
import { ApprovalRequest, User as UserType } from '../types';

interface ApprovalsViewProps {
  approvals: ApprovalRequest[];
  currentUser?: UserType | null;
  onDecideApproval: (id: string, status: 'approved' | 'rejected', notes?: string) => Promise<void> | void;
  onDeleteApproval: (id: string) => Promise<void> | void;
  onBulkApprovalAction: (
    ids: string[],
    action: 'approve' | 'reject' | 'delete',
    notes?: string
  ) => Promise<void> | void;
  onSelectTicket: (ticketId: string) => void;
}

type StatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

export const ApprovalsView: React.FC<ApprovalsViewProps> = ({
  approvals,
  currentUser,
  onDecideApproval,
  onDeleteApproval,
  onBulkApprovalAction,
  onSelectTicket,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Single or Bulk Decision Modal State
  const [decisionModal, setDecisionModal] = useState<{
    mode: 'single' | 'bulk';
    action: 'approved' | 'rejected';
    targetApproval?: ApprovalRequest;
    targetIds: string[];
  } | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');

  // Single or Bulk Delete Confirmation Modal State
  const [deleteModal, setDeleteModal] = useState<{
    mode: 'single' | 'bulk';
    targetApproval?: ApprovalRequest;
    targetIds: string[];
  } | null>(null);

  const masterCheckboxRef = useRef<HTMLInputElement>(null);

  const canManageApprovals = useMemo(() => {
    if (!currentUser || currentUser.role === 'requester') return false;
    if (currentUser.role === 'superadmin') return true;
    if (currentUser.privileges?.canManageApprovals === true) return true;
    if (
      (currentUser.role === 'admin' || currentUser.role === 'manager') &&
      currentUser.privileges?.canManageApprovals !== false
    ) {
      return true;
    }
    return false;
  }, [currentUser]);

  // Keep selectedIds pruned when approvals list changes
  useEffect(() => {
    const validIdSet = new Set(approvals.map((a) => a.id));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIdSet.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [approvals]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const a of approvals) {
      if (a.status === 'pending') pending += 1;
      else if (a.status === 'approved') approved += 1;
      else if (a.status === 'rejected') rejected += 1;
    }
    return { all: approvals.length, pending, approved, rejected };
  }, [approvals]);

  const filteredApprovals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return approvals.filter((appr) => {
      if (statusFilter !== 'all' && appr.status !== statusFilter) return false;
      if (!q) return true;
      return (
        appr.ticketId.toLowerCase().includes(q) ||
        (appr.catalogItemTitle || '').toLowerCase().includes(q) ||
        (appr.requesterName || '').toLowerCase().includes(q) ||
        (appr.approverName || '').toLowerCase().includes(q) ||
        (appr.approverEmail || '').toLowerCase().includes(q)
      );
    });
  }, [approvals, statusFilter, searchQuery]);

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const visibleSelectedCount = useMemo(
    () => filteredApprovals.filter((a) => selectedIdSet.has(a.id)).length,
    [filteredApprovals, selectedIdSet]
  );

  const allVisibleSelected =
    filteredApprovals.length > 0 && visibleSelectedCount === filteredApprovals.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < filteredApprovals.length;

  useEffect(() => {
    if (masterCheckboxRef.current) {
      masterCheckboxRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

  const selectedPendingIds = useMemo(
    () => approvals.filter((a) => selectedIdSet.has(a.id) && a.status === 'pending').map((a) => a.id),
    [approvals, selectedIdSet]
  );

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredApprovals.map((a) => a.id);
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const selectAllPendingVisible = () => {
    const pendingVisibleIds = filteredApprovals
      .filter((a) => a.status === 'pending')
      .map((a) => a.id);
    setSelectedIds(pendingVisibleIds);
  };

  const clearSelection = () => {
    setSelectedIds([]);
  };

  const handleConfirmDecision = async () => {
    if (!decisionModal || busy) return;
    setBusy(true);
    try {
      if (decisionModal.mode === 'single' && decisionModal.targetApproval) {
        await onDecideApproval(decisionModal.targetApproval.id, decisionModal.action, decisionNotes);
        setSelectedIds((prev) => prev.filter((id) => id !== decisionModal.targetApproval!.id));
      } else if (decisionModal.mode === 'bulk' && decisionModal.targetIds.length > 0) {
        const bulkAction = decisionModal.action === 'approved' ? 'approve' : 'reject';
        await onBulkApprovalAction(decisionModal.targetIds, bulkAction, decisionNotes);
        const doneSet = new Set(decisionModal.targetIds);
        setSelectedIds((prev) => prev.filter((id) => !doneSet.has(id)));
      }
      setDecisionModal(null);
      setDecisionNotes('');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteModal || busy) return;
    setBusy(true);
    try {
      if (deleteModal.mode === 'single' && deleteModal.targetApproval) {
        await onDeleteApproval(deleteModal.targetApproval.id);
        setSelectedIds((prev) => prev.filter((id) => id !== deleteModal.targetApproval!.id));
      } else if (deleteModal.mode === 'bulk' && deleteModal.targetIds.length > 0) {
        await onBulkApprovalAction(deleteModal.targetIds, 'delete');
        const deletedSet = new Set(deleteModal.targetIds);
        setSelectedIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      }
      setDeleteModal(null);
    } finally {
      setBusy(false);
    }
  };

  const statusColors: Record<string, string> = {
    pending:
      'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800/60 font-bold',
    approved:
      'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800/60 font-bold',
    rejected:
      'bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-800/60 font-bold',
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            Management Approvals Queue
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
            Review, mark, approve, reject, or delete pending and historical service catalog approval requests.
          </p>
        </div>

        {/* Status Filter Tabs */}
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-200/80 dark:bg-slate-900 border border-slate-300/80 dark:border-white/10 text-xs font-bold self-start sm:self-auto">
          {(
            [
              { id: 'all', label: 'All', count: counts.all },
              { id: 'pending', label: 'Pending', count: counts.pending },
              { id: 'approved', label: 'Approved', count: counts.approved },
              { id: 'rejected', label: 'Rejected', count: counts.rejected },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer flex items-center gap-1.5 ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              <span className="font-mono text-[10px] opacity-80">{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Toolbar: Search + Quick Mark/Select Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by ticket ID, item, requester, or approver..."
            className="w-full pl-8 pr-8 py-1.5 text-xs neu-input bg-white dark:bg-slate-900 border border-slate-300 dark:border-white/10 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 font-medium focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {canManageApprovals && filteredApprovals.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="neu-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              {allVisibleSelected ? (
                <CheckSquare className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              ) : (
                <Square className="w-3.5 h-3.5 text-slate-500" />
              )}
              <span>{allVisibleSelected ? 'Unmark All' : `Mark All (${filteredApprovals.length})`}</span>
            </button>

            <button
              type="button"
              onClick={selectAllPendingVisible}
              disabled={!filteredApprovals.some((a) => a.status === 'pending')}
              className="neu-btn px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Mark Pending ({filteredApprovals.filter((a) => a.status === 'pending').length})</span>
            </button>

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer"
              >
                Clear ({selectedIds.length})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bulk Action Bar (Visible whenever 1+ approvals are marked) */}
      {canManageApprovals && selectedIds.length > 0 && (
        <div className="p-3 rounded-xl bg-cyan-50/90 dark:bg-cyan-950/40 border border-cyan-300/90 dark:border-cyan-700/60 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
          <div className="flex items-center gap-2 text-xs">
            <span className="px-2 py-0.5 rounded-md bg-cyan-600 text-white font-mono font-bold text-[11px]">
              {selectedIds.length} Selected
            </span>
            <span className="text-slate-700 dark:text-slate-200 font-semibold">
              {selectedPendingIds.length} pending
              {selectedIds.length - selectedPendingIds.length > 0
                ? ` · ${selectedIds.length - selectedPendingIds.length} decided`
                : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={selectedPendingIds.length === 0 || busy}
              onClick={() => {
                setDecisionNotes('');
                setDecisionModal({
                  mode: 'bulk',
                  action: 'approved',
                  targetIds: selectedPendingIds,
                });
              }}
              className="px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <CheckCircle className="w-3.5 h-3.5" />
              <span>Approve Marked ({selectedPendingIds.length})</span>
            </button>

            <button
              type="button"
              disabled={selectedPendingIds.length === 0 || busy}
              onClick={() => {
                setDecisionNotes('');
                setDecisionModal({
                  mode: 'bulk',
                  action: 'rejected',
                  targetIds: selectedPendingIds,
                });
              }}
              className="px-3 py-1.5 text-xs bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Reject Marked ({selectedPendingIds.length})</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setDeleteModal({
                  mode: 'bulk',
                  targetIds: [...selectedIds],
                })
              }
              className="px-3 py-1.5 text-xs bg-rose-600 hover:bg-rose-500 text-white rounded-lg font-bold shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Marked ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Approvals Queue Table */}
      <div className="neu-card rounded-2xl border border-slate-200/90 dark:border-white/10 overflow-hidden shadow-sm">
        <div className="max-h-[calc(100vh-280px)] min-h-[260px] overflow-y-auto overflow-x-auto custom-scrollbar">
          <table className="w-full text-left text-xs min-w-[920px]">
            <thead className="sticky top-0 z-10 bg-slate-200 dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-b border-slate-300/90 dark:border-white/10 uppercase tracking-wider font-extrabold text-[11px] shadow-xs">
              <tr>
                {canManageApprovals && (
                  <th className="py-3 px-3 w-10 text-center">
                    <input
                      ref={masterCheckboxRef}
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisible}
                      disabled={filteredApprovals.length === 0}
                      aria-label="Select all visible approval requests"
                      className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 cursor-pointer accent-cyan-600"
                    />
                  </th>
                )}
                <th className="py-3 px-3">Ticket ID</th>
                <th className="py-3 px-3">Requested Item / Service</th>
                <th className="py-3 px-3">Requester</th>
                <th className="py-3 px-3">Required Authority</th>
                <th className="py-3 px-3">Requested Date</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/90 dark:divide-white/5">
              {filteredApprovals.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManageApprovals ? 8 : 7}
                    className="py-12 text-center text-slate-600 dark:text-slate-400 font-medium"
                  >
                    {approvals.length === 0
                      ? 'No approval requests found in queue.'
                      : 'No approval requests match your current filter or search.'}
                  </td>
                </tr>
              ) : (
                filteredApprovals.map((appr) => {
                  const isPending = appr.status === 'pending';
                  const isMarked = selectedIdSet.has(appr.id);

                  return (
                    <tr
                      key={appr.id}
                      className={`transition-colors ${
                        isMarked
                          ? 'bg-cyan-50/80 dark:bg-cyan-950/30'
                          : 'hover:bg-cyan-50/50 dark:hover:bg-white/5'
                      }`}
                    >
                      {canManageApprovals && (
                        <td className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            checked={isMarked}
                            onChange={() => toggleSelectRow(appr.id)}
                            aria-label={`Select approval request ${appr.ticketId}`}
                            className="w-4 h-4 rounded text-cyan-600 focus:ring-cyan-500 cursor-pointer accent-cyan-600"
                          />
                        </td>
                      )}
                      <td
                        className="py-3 px-3 font-mono font-bold text-cyan-700 dark:text-cyan-400 cursor-pointer hover:underline"
                        onClick={() => onSelectTicket(appr.ticketId)}
                      >
                        {appr.ticketId}
                      </td>
                      <td className="py-3 px-3 font-bold text-slate-900 dark:text-slate-100">
                        <div>{appr.catalogItemTitle}</div>
                        {appr.notes && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal mt-0.5 line-clamp-1 max-w-xs">
                            {appr.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-800 dark:text-slate-200 font-medium">
                        {appr.requesterName}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono text-[11px] text-indigo-700 dark:text-indigo-400 uppercase font-bold">
                          {appr.approverName || appr.approverRole}
                        </div>
                        {appr.approverEmail && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                            {appr.approverEmail}
                          </div>
                        )}
                        {appr.emailDeliveryStatus && (
                          <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] rounded bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-300/80 dark:border-cyan-800/50 font-semibold">
                            {appr.emailDeliveryStatus === 'sent'
                              ? 'Approval Email Sent'
                              : 'Approval Email Dispatched'}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 font-medium whitespace-nowrap">
                        {new Date(appr.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`capitalize text-[11px] px-2 py-0.5 rounded-md inline-block ${
                            statusColors[appr.status] || ''
                          }`}
                        >
                          {appr.status}
                        </span>
                        {appr.decidedVia && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono mt-1">
                            via {appr.decidedVia === 'email' ? 'Email' : 'Portal'}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {isPending && canManageApprovals ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionNotes('');
                                  setDecisionModal({
                                    mode: 'single',
                                    action: 'approved',
                                    targetApproval: appr,
                                    targetIds: [appr.id],
                                  });
                                }}
                                className="px-2.5 py-1 text-xs bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold shadow-xs cursor-pointer transition-colors"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionNotes('');
                                  setDecisionModal({
                                    mode: 'single',
                                    action: 'rejected',
                                    targetApproval: appr,
                                    targetIds: [appr.id],
                                  });
                                }}
                                className="px-2.5 py-1 text-xs bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold shadow-xs cursor-pointer transition-colors"
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-600 dark:text-slate-400 font-mono font-medium mr-1">
                              {isPending
                                ? 'Awaiting Approver'
                                : `Decided by ${appr.approverName || 'Approver'}${
                                    appr.decidedVia === 'email' ? ' (Email)' : ''
                                  }`}
                            </span>
                          )}

                          {canManageApprovals && (
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteModal({
                                  mode: 'single',
                                  targetApproval: appr,
                                  targetIds: [appr.id],
                                })
                              }
                              title={`Delete approval request ${appr.ticketId}`}
                              aria-label={`Delete approval request ${appr.ticketId}`}
                              className="p-1.5 rounded-lg border border-rose-300/80 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-600 hover:text-white cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Single / Bulk Decision Confirmation Modal */}
      {decisionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar neu-modal p-6 rounded-2xl border border-slate-200/90 dark:border-white/15 space-y-4 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              {decisionModal.action === 'approved' ? (
                <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              )}
              <span>
                {decisionModal.mode === 'single' && decisionModal.targetApproval
                  ? `Confirm ${decisionModal.action.toUpperCase()}: ${decisionModal.targetApproval.catalogItemTitle}`
                  : `Confirm Bulk ${decisionModal.action === 'approved' ? 'Approval' : 'Rejection'} (${decisionModal.targetIds.length} Pending)`}
              </span>
            </h3>

            {decisionModal.mode === 'single' && decisionModal.targetApproval ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                Requester:{' '}
                <span className="text-slate-900 dark:text-slate-200 font-bold">
                  {decisionModal.targetApproval.requesterName}
                </span>{' '}
                · Ticket ID:{' '}
                <span className="font-mono text-cyan-700 dark:text-cyan-400 font-bold">
                  {decisionModal.targetApproval.ticketId}
                </span>
              </p>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                This will {decisionModal.action === 'approved' ? 'approve' : 'reject'}{' '}
                <strong className="text-slate-900 dark:text-white">
                  {decisionModal.targetIds.length} pending approval request
                  {decisionModal.targetIds.length === 1 ? '' : 's'}
                </strong>{' '}
                at once.
              </p>
            )}

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {decisionModal.action === 'approved'
                ? 'Approving will immediately open the linked ticket(s) for IT fulfillment.'
                : 'Rejecting will automatically close the linked ticket(s) in the portal.'}
            </p>

            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                Approval Decision Notes / Justification
              </label>
              <textarea
                rows={3}
                placeholder="e.g. Budget verified for Q3, license assigned from pool..."
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                className="w-full p-2.5 text-xs neu-input rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-500 font-medium focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDecisionModal(null)}
                className="neu-btn px-3.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 font-semibold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDecision}
                className={`px-4 py-1.5 text-xs font-bold text-white rounded-lg shadow-sm cursor-pointer transition-colors disabled:opacity-50 ${
                  decisionModal.action === 'approved'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-rose-600 hover:bg-rose-500'
                }`}
              >
                {busy
                  ? 'Processing...'
                  : `Confirm ${decisionModal.action === 'approved' ? 'Approval' : 'Rejection'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single / Bulk Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto custom-scrollbar neu-modal p-6 rounded-2xl border border-rose-300 dark:border-rose-500/40 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {deleteModal.mode === 'single'
                    ? 'Delete Approval Request'
                    : `Delete ${deleteModal.targetIds.length} Approval Requests`}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Permanently remove from Management Approvals Queue
                </p>
              </div>
            </div>

            {deleteModal.mode === 'single' && deleteModal.targetApproval ? (
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                Are you sure you want to delete the approval request for{' '}
                <strong className="text-slate-900 dark:text-white">
                  {deleteModal.targetApproval.catalogItemTitle}
                </strong>{' '}
                (Ticket{' '}
                <span className="font-mono text-cyan-700 dark:text-cyan-400 font-bold">
                  {deleteModal.targetApproval.ticketId}
                </span>
                )? This action is logged and cannot be undone.
              </p>
            ) : (
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed font-medium">
                Are you sure you want to permanently delete{' '}
                <strong className="text-slate-900 dark:text-white">
                  {deleteModal.targetIds.length} selected approval request
                  {deleteModal.targetIds.length === 1 ? '' : 's'}
                </strong>{' '}
                from the queue? This action is logged and cannot be undone.
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteModal(null)}
                className="neu-btn px-3.5 py-1.5 text-xs text-slate-700 dark:text-slate-300 font-semibold rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 text-xs font-bold text-white rounded-lg bg-rose-600 hover:bg-rose-500 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {busy
                  ? 'Deleting...'
                  : deleteModal.mode === 'single'
                  ? 'Delete Request'
                  : `Delete (${deleteModal.targetIds.length})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
