import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  DoorOpen,
  RotateCcw,
  LogIn,
  QrCode,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  X,
  Check,
  History,
  Ban,
  Settings2,
  UserCheck,
  Search,
} from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import type { AuthUser } from '../shared/types';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import { QrCodeDisplay, QrScannerPanel } from './QrTools';
import { getNowKolkata, getSuggestedNextKolkataSlot, validateStartEndSchedule } from '../shared/dateTimeValidation';

interface GatePassTransactionItem {
  id: number;
  action: string;
  recordedDate: string;
  recordedTime: string;
  recordedByName: string;
  verificationMethod: string;
  geoStatus: string | null;
  distanceMeters: number | null;
  details: string | null;
  createdAt: string;
}

interface GatePassItem {
  id: string;
  studentUserId: string;
  studentName: string;
  rollNumber: string;
  department: string;
  academicYear: string;
  classSection: string;
  studentSignature: string | null;
  leavingDate: string;
  expectedReturnDate: string;
  expectedReturnTime: string | null;
  reason: string;
  recipientId: string;
  recipientName: string;
  requestedLeavingTime: string;
  actualDepartureDate: string | null;
  actualDepartureTime: string | null;
  departureRecorderName: string | null;
  departureGeoStatus: string | null;
  departureGeoDistanceM: number | null;
  actualReturnDate: string | null;
  actualReturnTime: string | null;
  returnRecorderName: string | null;
  returnGeoStatus: string | null;
  returnGeoDistanceM: number | null;
  qrToken: string | null;
  qrIssuedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  expiredAt: string | null;
  transactions?: GatePassTransactionItem[];
  status: string;
  reviewerName: string | null;
  reviewerNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

interface GeofenceInfo {
  configured: boolean;
  enabled: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  label: string;
  strictMode: boolean;
}

interface GeofenceEvalResult {
  geoState: 'UNCONFIGURED' | 'DISABLED' | 'VERIFIED_INSIDE' | 'OUTSIDE_BOUNDARY' | 'GPS_UNAVAILABLE' | 'PERMISSION_DENIED';
  geoVerified: boolean;
  locationAvailable: boolean;
  geoStatus: string;
  distanceMeters: number | null;
  withinBoundary: boolean | null;
  latitude: number | null;
  longitude: number | null;
  config: GeofenceInfo;
}

interface QrInspectionResult {
  found: boolean;
  verificationStatus: string;
  statusMessage: string;
  validForExit: boolean;
  validForReturn: boolean;
  recommendedAction: 'EXIT' | 'RETURN' | 'NONE';
  blockedByGeofence: boolean;
  geofenceBlockReason: string | null;
  geoResult: GeofenceEvalResult;
  pass: GatePassItem;
}

interface EntryQrInspectionResult {
  found: boolean;
  verificationStatus: string;
  statusMessage: string;
  eligibleForEntry: boolean;
  presenceStatus: 'ELIGIBLE_FOR_ENTRY' | 'ALREADY_INSIDE' | 'OUT_ON_GATE_PASS';
  blockedByGeofence: boolean;
  geofenceBlockReason: string | null;
  geoResult: GeofenceEvalResult;
  student: {
    userId: string;
    rosterId: string | null;
    fullName: string;
    rollNumber: string;
    department: string;
    programme: string;
    academicYear: string;
    semester: string | null;
    classSection: string;
    isHostelResident: boolean;
    isActive: boolean;
    profilePhoto: string | null;
  };
  lastEntry: {
    id: string;
    entryDate: string;
    entryTime: string;
    recordedByName: string;
    createdAt: string;
  } | null;
  openExitPass: {
    id: string;
    leavingDate: string;
    actualDepartureDate: string | null;
    actualDepartureTime: string;
    reason: string;
  } | null;
}

interface GateOperationHistoryItem {
  id: string;
  operationType: 'Entry' | 'Exit' | 'Return';
  studentUserId: string;
  studentName: string;
  rollNumber: string;
  department: string;
  classSection: string | null;
  actualDate: string;
  actualTime: string;
  verificationResult: string;
  verificationMethod: string;
  geoVerified: boolean;
  geoStatus: string | null;
  distanceMeters: number | null;
  securityOfficerId: string;
  securityOfficerName: string;
  gatePassId: string | null;
  notes: string | null;
  createdAt: string;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function GatePassView({ user }: { user: AuthUser }) {
  const [passes, setPasses] = useState<GatePassItem[]>([]);
  const [gateOperationsHistory, setGateOperationsHistory] = useState<GateOperationHistoryItem[]>([]);
  const [myStudentQrToken, setMyStudentQrToken] = useState<string | null>(user.studentQrToken ?? null);
  const [showStudentIdModal, setShowStudentIdModal] = useState(false);
  const [canRecordDeparture, setCanRecordDeparture] = useState(false);
  const [canConfigureGeofence, setCanConfigureGeofence] = useState(false);
  const [geofence, setGeofence] = useState<GeofenceInfo | null>(null);
  const [recipients, setRecipients] = useState<Array<{ id: string; fullName: string; baseRole: string; staffClassification?: string | null }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [activeRecordsTab, setActiveRecordsTab] = useState<'passes' | 'history'>('passes');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Pending' | 'Approved' | 'Completed' | 'Rejected' | 'Cancelled' | 'Expired'>('All');

  // Entry, Exit & Return History Filters
  const [historyOpFilter, setHistoryOpFilter] = useState<'All' | 'Entry' | 'Exit' | 'Return'>('All');
  const [historyGeoFilter, setHistoryGeoFilter] = useState<'All' | 'Geo-Verified' | 'Not Geo-Verified'>('All');
  const [historyDateFilter, setHistoryDateFilter] = useState('');
  const [historySearch, setHistorySearch] = useState('');

  // Student Request Form
  const nowIst = useKolkataNow();
  const todayDefault = getNowKolkata().date;
  const initialGpSlot = getSuggestedNextKolkataSlot(30, 120);
  const [rollNumber, setRollNumber] = useState(user.rollNumber ?? '');
  const [leavingDate, setLeavingDate] = useState(initialGpSlot.startDate);
  const [requestedLeavingTime, setRequestedLeavingTime] = useState(initialGpSlot.startTime);
  const [expectedReturnDate, setExpectedReturnDate] = useState(initialGpSlot.endDate);
  const [expectedReturnTime, setExpectedReturnTime] = useState(initialGpSlot.endTime);
  const [reason, setReason] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [typedSignature, setTypedSignature] = useState('');
  const [hasDrawnSignature, setHasDrawnSignature] = useState(false);

  // Inline Decision / Cancellation / Manual Logging Panels
  const [decidingPass, setDecidingPass] = useState<{ id: string; studentName: string; decision: 'Approved' | 'Rejected' } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [cancellingPass, setCancellingPass] = useState<{ id: string; leavingDate: string } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [manualLogPass, setManualLogPass] = useState<{ id: string; studentName: string; mode: 'EXIT' | 'RETURN' } | null>(null);
  const [manualLogDate, setManualLogDate] = useState(todayDefault);
  const [manualLogTime, setManualLogTime] = useState(getNowKolkata().time);

  // QR Pass Modal & Details/History Modal
  const [qrPassModal, setQrPassModal] = useState<GatePassItem | null>(null);
  const [historyPassModal, setHistoryPassModal] = useState<GatePassItem | null>(null);

  // Admin Geo-Fence Configuration Panel
  const [showGeoConfig, setShowGeoConfig] = useState(false);
  const [geoEnabledInput, setGeoEnabledInput] = useState(false);
  const [geoStrictInput, setGeoStrictInput] = useState(false);
  const [geoLabelInput, setGeoLabelInput] = useState('Campus Geo-Fence Boundary');
  const [geoLatInput, setGeoLatInput] = useState('');
  const [geoLngInput, setGeoLngInput] = useState('');
  const [geoRadiusInput, setGeoRadiusInput] = useState('');
  const [savingGeo, setSavingGeo] = useState(false);

  // Security QR & Geo-Fence Verification State
  const [scanAction, setScanAction] = useState<'ENTRY' | 'EXIT' | 'RETURN'>('ENTRY');
  const [gpsCoords, setGpsCoords] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsPermState, setGpsPermState] = useState<'checking' | 'granted' | 'prompt' | 'denied' | 'unsupported' | 'unavailable'>('checking');
  const [gpsLoading, setGpsLoading] = useState(false);
  const [inspectedQr, setInspectedQr] = useState<QrInspectionResult | null>(null);
  const [inspectedEntry, setInspectedEntry] = useState<{ token: string; result: EntryQrInspectionResult } | null>(null);
  const [inspectingQr, setInspectingQr] = useState(false);
  const [confirmingTx, setConfirmingTx] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{
    passId: string;
    action: 'EXIT' | 'RETURN';
    nextStatus: string;
    studentName: string;
    rollNumber: string;
    recordedDate: string;
    recordedTime: string;
    geoResult: GeofenceEvalResult;
  } | null>(null);
  const [entryVerifyResult, setEntryVerifyResult] = useState<{
    entryId: string;
    studentName: string;
    rollNumber: string;
    department: string;
    recordedDate: string;
    recordedTime: string;
    verificationResult: string;
    geoResult: GeofenceEvalResult;
  } | null>(null);

  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [gpRes, recRes] = await Promise.all([
        apiFetch<{
          canRecordDeparture: boolean;
          canConfigureGeofence?: boolean;
          geofence?: GeofenceInfo;
          myStudentQrToken?: string | null;
          gateOperationsHistory?: GateOperationHistoryItem[];
          passes: GatePassItem[];
        }>('/api/gate-passes'),
        apiFetch<{
          recipients: Array<{ id: string; fullName: string; baseRole: string; staffClassification?: string | null }>;
        }>('/api/recipients'),
      ]);
      setPasses(gpRes.passes);
      setGateOperationsHistory(gpRes.gateOperationsHistory ?? []);
      if (gpRes.myStudentQrToken) setMyStudentQrToken(gpRes.myStudentQrToken);
      setCanRecordDeparture(gpRes.canRecordDeparture);
      setCanConfigureGeofence(Boolean(gpRes.canConfigureGeofence));
      const gf = gpRes.geofence ?? null;
      setGeofence(gf);
      if (gf) {
        setGeoEnabledInput(gf.enabled);
        setGeoStrictInput(gf.strictMode);
        setGeoLabelInput(gf.label || 'Campus Geo-Fence Boundary');
        setGeoLatInput(gf.latitude !== null ? String(gf.latitude) : '');
        setGeoLngInput(gf.longitude !== null ? String(gf.longitude) : '');
        setGeoRadiusInput(gf.radiusMeters !== null ? String(gf.radiusMeters) : '');
      }
      const handlers = recRes.recipients.filter(
        (r) => r.baseRole === 'HOD' || (r.baseRole === 'Faculty/Staff' && r.staffClassification !== 'Regular Staff')
      );
      setRecipients(handlers);
      if (handlers[0] && !recipientId) setRecipientId(handlers[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load gate passes.');
    } finally {
      setLoading(false);
    }
  }

  function formatGeolocationFailure(err: GeolocationPositionError): string {
    const msg = err.message || '';
    const embeddedFrame = typeof window !== 'undefined' && window.self !== window.top;
    if (/policy/i.test(msg)) {
      return 'Geolocation has been disabled by the document permissions policy (embedded host iframe lacks allow="geolocation"; open app in standalone browser tab or allow geolocation in host iframe).';
    }
    if (err.code === err.PERMISSION_DENIED) {
      return embeddedFrame
        ? 'Location permission denied or restricted by embedded frame. Allow Location in browser site settings or open in a standalone tab.'
        : 'Location permission denied by browser/user. Allow Location in browser site settings and click Refresh GPS.';
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return 'Device GPS position unavailable (location service disabled or no GPS signal).';
    }
    if (err.code === err.TIMEOUT) {
      return 'GPS acquisition timed out. Move near open sky or click Refresh GPS to retry.';
    }
    return msg || 'GPS location unavailable.';
  }

  function refreshGpsPosition(onCaptured?: (lat: number, lng: number) => void) {
    if (!window.isSecureContext || !navigator.geolocation) {
      setGpsPermState('unsupported');
      setGpsCoords(null);
      setGpsError('Browser geolocation requires a secure HTTPS context or is unsupported on this device.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        setGpsCoords({
          latitude: lat,
          longitude: lng,
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
        setGpsPermState('granted');
        setGpsLoading(false);
        if (onCaptured) onCaptured(lat, lng);
      },
      (err) => {
        setGpsCoords(null);
        const detail = formatGeolocationFailure(err);
        setGpsPermState(err.code === err.PERMISSION_DENIED || /policy/i.test(err.message) ? 'denied' : 'unavailable');
        setGpsError(detail);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  }

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!canRecordDeparture && !canConfigureGeofence) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setGpsPermState('unsupported');
      return;
    }
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      navigator.permissions
        .query({ name: 'geolocation' as PermissionName })
        .then((status) => {
          setGpsPermState(status.state as 'granted' | 'prompt' | 'denied');
          status.onchange = () => setGpsPermState(status.state as 'granted' | 'prompt' | 'denied');
        })
        .catch(() => setGpsPermState('prompt'));
    }
    if (canRecordDeparture) {
      refreshGpsPosition();
    }
  }, [canRecordDeparture, canConfigureGeofence]);

  function getPointerPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = sigCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  }

  function startDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = sigCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    const pos = getPointerPos(e);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setHasDrawnSignature(true);
  }

  function moveDraw(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !sigCanvasRef.current) return;
    const ctx = sigCanvasRef.current.getContext('2d');
    if (!ctx) return;
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  }

  function endDraw() {
    drawingRef.current = false;
  }

  function clearSignature() {
    if (sigCanvasRef.current) {
      const ctx = sigCanvasRef.current.getContext('2d');
      if (ctx) ctx.clearRect(0, 0, sigCanvasRef.current.width, sigCanvasRef.current.height);
    }
    setHasDrawnSignature(false);
    setTypedSignature('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    let studentSignature = typedSignature.trim();
    if (hasDrawnSignature && sigCanvasRef.current) {
      studentSignature = sigCanvasRef.current.toDataURL('image/png');
    }
    if (!studentSignature) {
      setError('Please sign in the Student Signature pad or enter your signature.');
      return;
    }

    const scheduleError = validateStartEndSchedule({
      startDate: leavingDate,
      startTime: requestedLeavingTime,
      endDate: expectedReturnDate,
      endTime: expectedReturnTime,
      label: 'Gate pass',
      requireFutureStart: true,
      requireTimes: true,
    });
    if (scheduleError) {
      setError(scheduleError);
      return;
    }

    try {
      await apiFetch('/api/gate-passes', {
        method: 'POST',
        body: JSON.stringify({
          rollNumber,
          leavingDate,
          requestedLeavingTime,
          expectedReturnDate,
          expectedReturnTime,
          reason,
          recipientId,
          studentSignature,
        }),
      });
      setSuccess('Gate pass request submitted to selected authority.');
      setShowForm(false);
      setReason('');
      clearSignature();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit gate pass.');
    }
  }

  async function submitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!decidingPass) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/gate-passes/${decidingPass.id}/decide`, {
        method: 'PATCH',
        body: JSON.stringify({ decision: decidingPass.decision, reviewerNote: decisionNote.trim() }),
      });
      setSuccess(
        decidingPass.decision === 'Approved'
          ? `Gate pass approved for ${decidingPass.studentName} and unique QR code generated.`
          : `Gate pass rejected for ${decidingPass.studentName}.`
      );
      setDecidingPass(null);
      setDecisionNote('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update gate pass.');
    }
  }

  async function submitCancelRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!cancellingPass) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/gate-passes/${cancellingPass.id}/cancel`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: cancelReason.trim() || undefined }),
      });
      setSuccess('Pending gate pass request cancelled.');
      setCancellingPass(null);
      setCancelReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel gate pass request.');
    }
  }

  async function handleSaveGeofence(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (geoEnabledInput && (!geoLatInput.trim() || !geoLngInput.trim() || !geoRadiusInput.trim())) {
      setError('Campus latitude, longitude, and radius in metres are required when geo-fencing is enabled.');
      return;
    }
    setSavingGeo(true);
    try {
      const res = await apiFetch<{ ok: boolean; geofence: GeofenceInfo }>('/api/settings/geofence', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: geoEnabledInput,
          strictMode: geoStrictInput,
          label: geoLabelInput,
          latitude: geoLatInput.trim(),
          longitude: geoLngInput.trim(),
          radiusMeters: geoRadiusInput.trim(),
        }),
      });
      setGeofence(res.geofence);
      setShowGeoConfig(false);
      setSuccess('Campus GPS geo-fencing configuration saved and applied.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save campus geo-fence configuration.');
    } finally {
      setSavingGeo(false);
    }
  }

  // Step 1 of Security QR workflow: decode token -> retrieve Student ID or Gate Pass -> display details & separate geo check
  async function handleQrInspect(token: string) {
    setError(null);
    setSuccess(null);
    setVerifyResult(null);
    setEntryVerifyResult(null);
    setInspectedQr(null);
    setInspectedEntry(null);
    setInspectingQr(true);
    try {
      if (scanAction === 'ENTRY') {
        const res = await apiFetch<EntryQrInspectionResult>('/api/gate-passes/inspect-entry-qr', {
          method: 'POST',
          body: JSON.stringify({
            qrToken: token,
            latitude: gpsCoords?.latitude ?? null,
            longitude: gpsCoords?.longitude ?? null,
            geoUnavailableReason: gpsError ?? undefined,
          }),
        });
        setInspectedEntry({ token, result: res });
      } else {
        const res = await apiFetch<QrInspectionResult>('/api/gate-passes/inspect-qr', {
          method: 'POST',
          body: JSON.stringify({
            qrToken: token,
            latitude: gpsCoords?.latitude ?? null,
            longitude: gpsCoords?.longitude ?? null,
            geoUnavailableReason: gpsError ?? undefined,
          }),
        });
        setInspectedQr(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR token verification failed.');
    } finally {
      setInspectingQr(false);
    }
  }

  // Step 2 (Entry): confirm normal campus arrival using Student ID QR
  async function confirmEntryTransaction() {
    if (!inspectedEntry) return;
    setError(null);
    setSuccess(null);
    setConfirmingTx(true);
    try {
      const res = await apiFetch<{
        entryId: string;
        studentName: string;
        rollNumber: string;
        department: string;
        recordedDate: string;
        recordedTime: string;
        verificationResult: string;
        geoResult: GeofenceEvalResult;
      }>('/api/gate-passes/verify-entry-qr', {
        method: 'POST',
        body: JSON.stringify({
          qrToken: inspectedEntry.token,
          latitude: gpsCoords?.latitude ?? null,
          longitude: gpsCoords?.longitude ?? null,
          geoUnavailableReason: gpsError ?? undefined,
        }),
      });
      setEntryVerifyResult(res);
      setInspectedEntry(null);
      setSuccess(
        `Campus Entry verified: ${res.studentName} (${res.rollNumber}) at ${res.recordedDate} ${res.recordedTime}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record campus entry.');
    } finally {
      setConfirmingTx(false);
    }
  }

  // Step 2 (Exit/Return): confirm verified Gate Pass EXIT or RETURN transaction
  async function confirmQrTransaction(action: 'EXIT' | 'RETURN') {
    if (!inspectedQr || !inspectedQr.pass.qrToken) return;
    setError(null);
    setSuccess(null);
    setConfirmingTx(true);
    try {
      const res = await apiFetch<{
        passId: string;
        action: 'EXIT' | 'RETURN';
        nextStatus: string;
        studentName: string;
        rollNumber: string;
        recordedDate: string;
        recordedTime: string;
        geoResult: GeofenceEvalResult;
      }>('/api/gate-passes/verify-qr', {
        method: 'POST',
        body: JSON.stringify({
          qrToken: inspectedQr.pass.qrToken,
          action,
          latitude: gpsCoords?.latitude ?? null,
          longitude: gpsCoords?.longitude ?? null,
          geoUnavailableReason: gpsError ?? undefined,
        }),
      });
      setVerifyResult(res);
      setInspectedQr(null);
      setSuccess(
        `${res.action === 'EXIT' ? 'Gate Exit verified' : 'Gate Return verified & Pass Completed'}: ${res.studentName} (${res.rollNumber}) at ${res.recordedDate} ${res.recordedTime}.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record gate pass transaction.');
    } finally {
      setConfirmingTx(false);
    }
  }

  async function submitManualLog(e: React.FormEvent) {
    e.preventDefault();
    if (!manualLogPass) return;
    setError(null);
    setSuccess(null);
    try {
      if (manualLogPass.mode === 'EXIT') {
        await apiFetch(`/api/gate-passes/${manualLogPass.id}/departure`, {
          method: 'PATCH',
          body: JSON.stringify({
            actualDepartureDate: manualLogDate,
            actualDepartureTime: manualLogTime,
            latitude: gpsCoords?.latitude ?? null,
            longitude: gpsCoords?.longitude ?? null,
            geoUnavailableReason: gpsError ?? undefined,
          }),
        });
        setSuccess(`Actual gate exit logged (${manualLogDate} ${manualLogTime}).`);
      } else {
        await apiFetch(`/api/gate-passes/${manualLogPass.id}/return`, {
          method: 'PATCH',
          body: JSON.stringify({
            actualReturnDate: manualLogDate,
            actualReturnTime: manualLogTime,
            latitude: gpsCoords?.latitude ?? null,
            longitude: gpsCoords?.longitude ?? null,
            geoUnavailableReason: gpsError ?? undefined,
          }),
        });
        setSuccess(`Actual gate return logged (${manualLogDate} ${manualLogTime}). Gate pass marked Completed.`);
      }
      setManualLogPass(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log gate timestamp.');
    }
  }

  const liveDistanceMeters =
    gpsCoords && geofence?.configured && geofence.latitude !== null && geofence.longitude !== null
      ? Math.round(haversineMeters(gpsCoords.latitude, gpsCoords.longitude, geofence.latitude, geofence.longitude))
      : null;

  const counts = {
    All: passes.length,
    Pending: passes.filter((p) => p.status === 'Pending').length,
    Approved: passes.filter((p) => p.status === 'Approved').length,
    Completed: passes.filter((p) => p.status === 'Completed').length,
    Rejected: passes.filter((p) => p.status === 'Rejected').length,
    Cancelled: passes.filter((p) => p.status === 'Cancelled').length,
    Expired: passes.filter((p) => p.status === 'Expired').length,
  };

  const filteredPasses = statusFilter === 'All' ? passes : passes.filter((p) => p.status === statusFilter);
  const activeStudentQr = user.studentQrToken ?? myStudentQrToken;

  const filteredHistory = gateOperationsHistory.filter((item) => {
    if (historyOpFilter !== 'All' && item.operationType !== historyOpFilter) return false;
    if (historyGeoFilter === 'Geo-Verified' && !item.geoVerified) return false;
    if (historyGeoFilter === 'Not Geo-Verified' && item.geoVerified) return false;
    if (historyDateFilter && item.actualDate !== historyDateFilter) return false;
    if (historySearch.trim()) {
      const q = historySearch.trim().toLowerCase();
      const hay = `${item.studentName} ${item.rollNumber} ${item.department} ${item.securityOfficerName} ${item.gatePassId ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Gate Pass Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Student ID entry verification, gate pass requests, automatic QR passes, campus geo-fencing & entry/exit/return logs
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canConfigureGeofence && (
            <button
              type="button"
              onClick={() => setShowGeoConfig((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5 text-teal-600" />
              <span>{showGeoConfig ? 'Close Geo-Fence Setup' : 'Configure Campus Geo-Fence'}</span>
            </button>
          )}
          {user.baseRole === 'Student' && activeStudentQr && (
            <button
              type="button"
              onClick={() => setShowStudentIdModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 bg-white dark:bg-slate-900 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>My Student ID QR</span>
            </button>
          )}
          {user.baseRole === 'Student' && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-lg text-white bg-[#0B1F3F] hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? 'Close Form' : 'Request Gate Pass'}</span>
            </button>
          )}
        </div>
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Admin Campus Geo-Fence Configuration Panel */}
      {canConfigureGeofence && showGeoConfig && (
        <form onSubmit={handleSaveGeofence} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <MapPin className="w-4 h-4 text-teal-600" />
                <span>Campus GPS Geo-Fence Configuration (Administrator)</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Enter verified campus coordinates and boundary radius in metres. Coordinates remain unconfigured until saved.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                refreshGpsPosition((lat, lng) => {
                  setGeoLatInput(String(lat));
                  setGeoLngInput(String(lng));
                  if (!geoRadiusInput) setGeoRadiusInput('250');
                  setSuccess('Captured current device GPS coordinates. Review and save to store.');
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              <MapPin className="w-3.5 h-3.5 text-teal-600" />
              <span>{gpsLoading ? 'Locating...' : 'Use Current GPS'}</span>
            </button>
          </div>

          {gpsError && (
            <p className="text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2">
              {gpsError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Campus Boundary Label</label>
              <input
                type="text"
                value={geoLabelInput}
                onChange={(e) => setGeoLabelInput(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Campus Latitude (-90 to 90)</label>
              <input
                type="text"
                value={geoLatInput}
                onChange={(e) => setGeoLatInput(e.target.value)}
                placeholder="e.g. 12.951600"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Campus Longitude (-180 to 180)</label>
              <input
                type="text"
                value={geoLngInput}
                onChange={(e) => setGeoLngInput(e.target.value)}
                placeholder="e.g. 80.146200"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Radius (metres, 20–10000)</label>
              <input
                type="number"
                min={20}
                max={10000}
                value={geoRadiusInput}
                onChange={(e) => setGeoRadiusInput(e.target.value)}
                placeholder="e.g. 250"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div className="flex flex-col justify-end gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={geoEnabledInput} onChange={(e) => setGeoEnabledInput(e.target.checked)} className="rounded text-teal-600" />
                <span>Enable Geo-Fencing</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={geoStrictInput} onChange={(e) => setGeoStrictInput(e.target.checked)} className="rounded text-teal-600" />
                <span>Strict Mode (block if outside or GPS unavailable)</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowGeoConfig(false)} className="px-3.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={savingGeo} className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer disabled:opacity-50">
              {savingGeo ? 'Saving...' : 'Save Geo-Fence Configuration'}
            </button>
          </div>
        </form>
      )}

      {/* Geo-Fence & Security QR Verification Panel */}
      {canRecordDeparture && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600" />
                <span>Security Gate QR Verification & Geo-Fence Check</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {geofence?.configured
                  ? geofence.enabled
                    ? `Geo-Fence Active: ${geofence.label} (${geofence.radiusMeters}m radius · ${geofence.strictMode ? 'Strict Enforcement — requires verified GPS inside boundary' : 'Advisory Check — records GPS & flags unverified/outside'})`
                    : `Geo-Fence Configured (${geofence.radiusMeters}m) — Currently Disabled by Administrator`
                  : 'Campus Geo-Fence coordinates have not yet been configured by an Administrator.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => {
                    setScanAction('ENTRY');
                    setInspectedQr(null);
                    setInspectedEntry(null);
                    setVerifyResult(null);
                    setEntryVerifyResult(null);
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    scanAction === 'ENTRY' ? 'bg-[#0B1F3F] text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Verify Entry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScanAction('EXIT');
                    setInspectedQr(null);
                    setInspectedEntry(null);
                    setVerifyResult(null);
                    setEntryVerifyResult(null);
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    scanAction === 'EXIT' ? 'bg-[#0B1F3F] text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Verify Exit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setScanAction('RETURN');
                    setInspectedQr(null);
                    setInspectedEntry(null);
                    setVerifyResult(null);
                    setEntryVerifyResult(null);
                    setError(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                    scanAction === 'RETURN' ? 'bg-[#0B1F3F] text-white dark:bg-teal-600' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Verify Return
                </button>
              </div>
              <button
                type="button"
                onClick={() => refreshGpsPosition()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5 text-teal-600" />
                <span>{gpsLoading ? 'Locating...' : 'Refresh GPS'}</span>
              </button>
            </div>
          </div>

          {/* Separate Device GPS & Geo-Fence Status Banner */}
          <div className="text-xs rounded-lg px-3 py-2.5 border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-2">
            {gpsCoords ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  Location Available: {gpsCoords.latitude}, {gpsCoords.longitude} (±{gpsCoords.accuracy}m)
                </span>
                {liveDistanceMeters !== null && geofence?.radiusMeters && (
                  <span
                    className={`px-2 py-0.5 rounded font-semibold ${
                      liveDistanceMeters <= geofence.radiusMeters
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                    }`}
                  >
                    {liveDistanceMeters <= geofence.radiusMeters
                      ? `Inside Boundary (${liveDistanceMeters}m / ${geofence.radiusMeters}m)`
                      : `Outside Boundary (${liveDistanceMeters}m vs ${geofence.radiusMeters}m limit)`}
                  </span>
                )}
              </div>
            ) : (
              <span className="text-amber-800 dark:text-amber-300 flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>
                  {gpsError ??
                    `Location status (${gpsPermState}): GPS coordinates not acquired. ${
                      geofence?.enabled && geofence?.strictMode
                        ? 'Strict geo-fencing requires a verified GPS location inside campus boundary.'
                        : 'QR verification remains active, and geo-fence verification will be recorded as Not Geo-Verified.'
                    }`}
                </span>
              </span>
            )}
          </div>

          <QrScannerPanel
            title={
              scanAction === 'ENTRY'
                ? 'Campus Entry (Student ID) QR Scanner'
                : `Gate ${scanAction === 'EXIT' ? 'Exit' : 'Return'} (Gate Pass) QR Scanner`
            }
            subtitle={
              scanAction === 'ENTRY'
                ? 'Step 1: Scan the student\'s persistent Student ID QR (no Gate Pass required) to verify active student identity and campus boundary before recording arrival.'
                : 'Step 1: Scan student\'s approved Gate Pass QR (or upload QR image / enter token as fallback) to retrieve and verify the pass before recording.'
            }
            placeholder={
              scanAction === 'ENTRY'
                ? 'Scan or paste DS-ID-... Student ID token'
                : 'Scan or paste DS-GP-... Gate Pass verification token'
            }
            scanHint={
              scanAction === 'ENTRY'
                ? 'Point camera steadily at the student\'s Student ID QR code'
                : 'Point camera steadily at the student\'s approved Gate Pass QR code'
            }
            actionLabel={
              inspectingQr
                ? 'Checking...'
                : scanAction === 'ENTRY'
                  ? 'Verify Student ID QR'
                  : 'Verify QR Pass'
            }
            disabled={inspectingQr || confirmingTx}
            resetKey={scanAction}
            onDetected={handleQrInspect}
          />

          {/* Step 2 (Verify Entry): Student Identity & Geo-Fence Inspection Card */}
          {scanAction === 'ENTRY' && inspectedEntry && (
            <div
              className={`rounded-xl border p-4 space-y-3 text-xs ${
                inspectedEntry.result.eligibleForEntry
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  {inspectedEntry.result.student.profilePhoto ? (
                    <img
                      src={inspectedEntry.result.student.profilePhoto}
                      alt={inspectedEntry.result.student.fullName}
                      className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-[#0B1F3F] text-white flex items-center justify-center text-xs font-bold shrink-0">
                      {inspectedEntry.result.student.fullName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {inspectedEntry.result.student.fullName} ({inspectedEntry.result.student.rollNumber})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded font-semibold ${
                          inspectedEntry.result.student.isActive
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {inspectedEntry.result.student.isActive ? 'Active Student Account' : 'Inactive Account'}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                      {inspectedEntry.result.student.programme} · {inspectedEntry.result.student.academicYear}
                      {inspectedEntry.result.student.semester ? ` · Sem ${inspectedEntry.result.student.semester}` : ''} · {inspectedEntry.result.student.classSection}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedEntry(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-white/80 dark:bg-slate-900/70 rounded-lg p-3 border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-[11px] text-slate-500">Operation Mode</p>
                  <p className="font-semibold text-slate-900 dark:text-white">Normal Campus Entry (No Gate Pass Needed)</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Residency</p>
                  <p className="font-medium text-slate-900 dark:text-white">
                    {inspectedEntry.result.student.isHostelResident ? 'Hostel Resident' : 'Day Scholar'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Today&apos;s Campus Status</p>
                  <p className="font-mono font-medium text-slate-900 dark:text-white">
                    {inspectedEntry.result.lastEntry
                      ? `Entered at ${inspectedEntry.result.lastEntry.entryTime}`
                      : inspectedEntry.result.openExitPass
                        ? `Exited via Pass (${inspectedEntry.result.openExitPass.actualDepartureTime})`
                        : 'Not yet recorded today'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                  <p className="text-[11px] font-semibold text-slate-500">1. Student ID & Presence Verification</p>
                  <p
                    className={`mt-0.5 font-medium ${
                      inspectedEntry.result.eligibleForEntry
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {inspectedEntry.result.statusMessage}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                  <p className="text-[11px] font-semibold text-slate-500">2. Campus Geo-Fence Verification</p>
                  <p
                    className={`mt-0.5 font-medium ${
                      inspectedEntry.result.geoResult.geoVerified
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : inspectedEntry.result.geoResult.geoState === 'OUTSIDE_BOUNDARY'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {inspectedEntry.result.geoResult.geoStatus}
                  </p>
                </div>
              </div>

              {inspectedEntry.result.blockedByGeofence && inspectedEntry.result.geofenceBlockReason && (
                <p className="text-rose-700 dark:text-rose-300 font-medium bg-rose-100/70 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
                  {inspectedEntry.result.geofenceBlockReason}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {inspectedEntry.result.eligibleForEntry ? (
                  <button
                    type="button"
                    disabled={confirmingTx || inspectedEntry.result.blockedByGeofence}
                    onClick={confirmEntryTransaction}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>{confirmingTx ? 'Recording...' : 'Confirm & Record Campus Entry'}</span>
                  </button>
                ) : inspectedEntry.result.presenceStatus === 'OUT_ON_GATE_PASS' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setScanAction('RETURN');
                      setInspectedEntry(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Switch to Verify Return (Gate Pass QR)</span>
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {scanAction === 'ENTRY' && entryVerifyResult && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs space-y-1">
              <p className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>
                  Campus Entry Verified · {entryVerifyResult.studentName} ({entryVerifyResult.rollNumber})
                </span>
              </p>
              <p className="text-slate-700 dark:text-slate-300 font-mono">
                Entry ID: {entryVerifyResult.entryId} · Recorded: {entryVerifyResult.recordedDate} {entryVerifyResult.recordedTime} · Result: {entryVerifyResult.verificationResult}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Geo-Fence Verification: {entryVerifyResult.geoResult.geoStatus}
              </p>
            </div>
          )}

          {/* Step 2 (Verify Exit / Return): Approved Gate Pass Inspection & Confirmation Card */}
          {scanAction !== 'ENTRY' && inspectedQr && (
            <div
              className={`rounded-xl border p-4 space-y-3 text-xs ${
                inspectedQr.validForExit || inspectedQr.validForReturn
                  ? 'border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20'
                  : 'border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 dark:text-white">
                      {inspectedQr.pass.studentName} ({inspectedQr.pass.rollNumber})
                    </span>
                    <StatusIndicator status={inspectedQr.pass.status} />
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                    {inspectedQr.pass.department} · {inspectedQr.pass.academicYear} ({inspectedQr.pass.classSection})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedQr(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 bg-white/80 dark:bg-slate-900/70 rounded-lg p-3 border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-[11px] text-slate-500">Planned Exit</p>
                  <p className="font-mono font-medium text-slate-900 dark:text-white">
                    {inspectedQr.pass.leavingDate} · {inspectedQr.pass.requestedLeavingTime}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Expected Return</p>
                  <p className="font-mono font-medium text-slate-900 dark:text-white">
                    {inspectedQr.pass.expectedReturnDate} · {inspectedQr.pass.expectedReturnTime ?? 'Same Day'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Authorised By</p>
                  <p className="font-medium text-slate-900 dark:text-white">
                    {inspectedQr.pass.reviewerName ?? inspectedQr.pass.recipientName}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Actual Gate Logs</p>
                  <p className="font-mono text-slate-800 dark:text-slate-200">
                    {inspectedQr.pass.actualDepartureTime
                      ? `Out ${inspectedQr.pass.actualDepartureTime}`
                      : 'Exit pending'}
                    {inspectedQr.pass.actualReturnTime ? ` · In ${inspectedQr.pass.actualReturnTime}` : ''}
                  </p>
                </div>
              </div>

              <p className="text-slate-700 dark:text-slate-300">
                <span className="font-semibold">Reason:</span> {inspectedQr.pass.reason}
              </p>

              {/* Separate QR Validity vs Geo-Fence Verification Status */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                  <p className="text-[11px] font-semibold text-slate-500">1. QR & Pass Verification</p>
                  <p
                    className={`mt-0.5 font-medium ${
                      inspectedQr.validForExit || inspectedQr.validForReturn
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {inspectedQr.statusMessage}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2">
                  <p className="text-[11px] font-semibold text-slate-500">2. Campus Geo-Fence Verification</p>
                  <p
                    className={`mt-0.5 font-medium ${
                      inspectedQr.geoResult.geoVerified
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : inspectedQr.geoResult.geoState === 'OUTSIDE_BOUNDARY'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {inspectedQr.geoResult.geoStatus}
                  </p>
                </div>
              </div>

              {inspectedQr.blockedByGeofence && inspectedQr.geofenceBlockReason && (
                <p className="text-rose-700 dark:text-rose-300 font-medium bg-rose-100/70 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
                  {inspectedQr.geofenceBlockReason}
                </p>
              )}

              {/* Contextual Transaction Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {scanAction === 'EXIT' && inspectedQr.validForExit && (
                  <button
                    type="button"
                    disabled={confirmingTx || inspectedQr.blockedByGeofence}
                    onClick={() => confirmQrTransaction('EXIT')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white hover:bg-[#133262] dark:bg-teal-600 dark:hover:bg-teal-700 disabled:opacity-50 cursor-pointer"
                  >
                    <DoorOpen className="w-3.5 h-3.5" />
                    <span>{confirmingTx ? 'Recording...' : 'Confirm & Record Actual Gate Exit'}</span>
                  </button>
                )}

                {scanAction === 'RETURN' && inspectedQr.validForReturn && (
                  <button
                    type="button"
                    disabled={confirmingTx || inspectedQr.blockedByGeofence}
                    onClick={() => confirmQrTransaction('RETURN')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{confirmingTx ? 'Recording...' : 'Confirm & Record Actual Gate Return'}</span>
                  </button>
                )}

                {scanAction === 'RETURN' && inspectedQr.validForExit && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                      Gate Exit has not been recorded yet — Return cannot be logged before Exit.
                    </span>
                    <button
                      type="button"
                      disabled={confirmingTx || inspectedQr.blockedByGeofence}
                      onClick={() => {
                        setScanAction('EXIT');
                        confirmQrTransaction('EXIT');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white cursor-pointer disabled:opacity-50"
                    >
                      Record Exit Now Instead
                    </button>
                  </div>
                )}

                {scanAction === 'EXIT' && inspectedQr.validForReturn && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                      Duplicate Exit prevented — this pass already exited at {inspectedQr.pass.actualDepartureTime}.
                    </span>
                    <button
                      type="button"
                      disabled={confirmingTx || inspectedQr.blockedByGeofence}
                      onClick={() => {
                        setScanAction('RETURN');
                        confirmQrTransaction('RETURN');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white cursor-pointer disabled:opacity-50"
                    >
                      Record Return Now Instead
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {scanAction !== 'ENTRY' && verifyResult && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 text-xs space-y-1">
              <p className="font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>
                  {verifyResult.action === 'EXIT' ? 'Gate Exit Verified' : 'Gate Return Verified · Pass Completed'} · {verifyResult.studentName} ({verifyResult.rollNumber})
                </span>
              </p>
              <p className="text-slate-700 dark:text-slate-300 font-mono">
                Pass ID: {verifyResult.passId} · Recorded: {verifyResult.recordedDate} {verifyResult.recordedTime} · Status: {verifyResult.nextStatus}
              </p>
              <p className="text-slate-600 dark:text-slate-400">
                Geo-Fence Verification: {verifyResult.geoResult.geoStatus}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Student Request Form */}
      {showForm && user.baseRole === 'Student' && (
        <form onSubmit={handleSubmit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Student Gate Pass Request</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Student Name</label>
              <input type="text" value={user.fullName} readOnly className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Roll Number / Student ID *</label>
              <input type="text" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Authorised Recipient (HOD / Faculty) *</label>
              <select value={recipientId} onChange={(e) => setRecipientId(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>{r.fullName} ({r.baseRole})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Departure Date *</label>
              <input
                type="date"
                min={todayDefault}
                value={leavingDate}
                onChange={(e) => {
                  setLeavingDate(e.target.value);
                  if (expectedReturnDate < e.target.value) setExpectedReturnDate(e.target.value);
                }}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Planned Departure Time * <span className="font-normal text-slate-400">(IST now: {nowIst.time})</span>
              </label>
              <input
                type="time"
                min={leavingDate === nowIst.date ? nowIst.time : undefined}
                value={requestedLeavingTime}
                onChange={(e) => setRequestedLeavingTime(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expected Return Date *</label>
                <input type="date" min={leavingDate} value={expectedReturnDate} onChange={(e) => setExpectedReturnDate(e.target.value)} required className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expected Return Time *</label>
                <input
                  type="time"
                  min={expectedReturnDate === leavingDate ? requestedLeavingTime || undefined : undefined}
                  value={expectedReturnTime}
                  onChange={(e) => setExpectedReturnTime(e.target.value)}
                  required
                  className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Reason for Leaving *</label>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Student Signature * (Draw below or type signature)</label>
              <button type="button" onClick={clearSignature} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer">
                <RotateCcw className="w-3 h-3" /> Clear Signature
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <canvas
                ref={sigCanvasRef}
                width={320}
                height={84}
                onPointerDown={startDraw}
                onPointerMove={moveDraw}
                onPointerUp={endDraw}
                onPointerLeave={endDraw}
                className="w-full h-[84px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white touch-none cursor-crosshair"
              />
              <div>
                <input
                  type="text"
                  value={typedSignature}
                  onChange={(e) => setTypedSignature(e.target.value)}
                  placeholder="Or type full signature text"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 italic"
                />
                <p className="text-[11px] text-slate-500 mt-1">A unique QR pass is generated automatically upon approval.</p>
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 text-sm font-semibold rounded-lg text-white bg-teal-600 hover:bg-teal-700 cursor-pointer">
              Submit Gate Pass
            </button>
          </div>
        </form>
      )}

      {/* Inline Decision Note Form */}
      {decidingPass && (
        <form onSubmit={submitDecision} className="bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {decidingPass.decision} Gate Pass · {decidingPass.studentName}
            </h3>
            <button type="button" onClick={() => setDecidingPass(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Cancel</button>
          </div>
          <input
            type="text"
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder={`Optional reviewer note for ${decidingPass.decision.toLowerCase()} decision...`}
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            type="submit"
            className={`px-4 py-2 text-xs font-semibold rounded-lg text-white cursor-pointer ${
              decidingPass.decision === 'Approved' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            Confirm {decidingPass.decision}
          </button>
        </form>
      )}

      {/* Inline Student Cancel Request Form */}
      {cancellingPass && (
        <form onSubmit={submitCancelRequest} className="bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Cancel Pending Gate Pass ({cancellingPass.leavingDate})
            </h3>
            <button type="button" onClick={() => setCancellingPass(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Keep Request</button>
          </div>
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Optional cancellation reason..."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer">
            Confirm Cancel Request
          </button>
        </form>
      )}

      {/* Inline Manual Departure / Return Timestamp Fallback Form */}
      {manualLogPass && (
        <form onSubmit={submitManualLog} className="bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Gate Desk Fallback {manualLogPass.mode === 'EXIT' ? 'Exit' : 'Return'} Log · {manualLogPass.studentName}
            </h3>
            <button type="button" onClick={() => setManualLogPass(null)} className="text-xs text-slate-500 hover:underline cursor-pointer">Cancel</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Actual {manualLogPass.mode === 'EXIT' ? 'Exit' : 'Return'} Date</label>
              <input type="date" max={nowIst.date} value={manualLogDate} onChange={(e) => setManualLogDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">
                Actual {manualLogPass.mode === 'EXIT' ? 'Exit' : 'Return'} Time <span className="font-normal text-slate-400">(IST now: {nowIst.time})</span>
              </label>
              <input type="time" max={manualLogDate === nowIst.date ? nowIst.time : undefined} value={manualLogTime} onChange={(e) => setManualLogTime(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
          </div>
          <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
            Record Gate {manualLogPass.mode === 'EXIT' ? 'Exit' : 'Return'}
          </button>
        </form>
      )}

      {/* Approved Gate Pass QR Modal */}
      {qrPassModal && qrPassModal.qrToken && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Approved Gate Pass QR</h3>
              <button type="button" onClick={() => setQrPassModal(null)} className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
              <p className="font-semibold text-slate-900 dark:text-white">{qrPassModal.studentName} ({qrPassModal.rollNumber})</p>
              <p>{qrPassModal.department} · Planned Exit: {qrPassModal.leavingDate} ({qrPassModal.requestedLeavingTime})</p>
              <p>Expected Return: {qrPassModal.expectedReturnDate} ({qrPassModal.expectedReturnTime ?? 'Same Day'})</p>
              <p>Approved by: {qrPassModal.reviewerName ?? qrPassModal.recipientName}</p>
            </div>
            <div className="flex justify-center py-2">
              <QrCodeDisplay
                value={qrPassModal.qrToken}
                label="Present to Security at Campus Gate"
                size={190}
                allowDownload
                downloadName={`gate-pass-${qrPassModal.id}.png`}
              />
            </div>
            <p className="text-[11px] text-slate-500 text-center">
              Automatically generated upon approval. Valid for one Gate Exit and one Gate Return verification (zero personal info stored inside token).
            </p>
          </div>
        </div>
      )}

      {/* Pass Details & Complete History Modal */}
      {historyPassModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[85vh] flex flex-col shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Gate Pass Details & Audit History</h3>
                <p className="text-xs text-slate-500 font-mono">{historyPassModal.id} · {historyPassModal.studentName} ({historyPassModal.rollNumber})</p>
              </div>
              <button type="button" onClick={() => setHistoryPassModal(null)} className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-950/60 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-slate-500">Status</p>
                  <div className="mt-1"><StatusIndicator status={historyPassModal.status} /></div>
                </div>
                <div>
                  <p className="text-slate-500">Reviewer</p>
                  <p className="font-medium text-slate-900 dark:text-white mt-0.5">{historyPassModal.reviewerName ?? historyPassModal.recipientName}</p>
                  {historyPassModal.reviewerNote && <p className="text-slate-600 dark:text-slate-400">Note: {historyPassModal.reviewerNote}</p>}
                </div>
                <div>
                  <p className="text-slate-500">Planned Exit / Expected Return</p>
                  <p className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    Out: {historyPassModal.leavingDate} {historyPassModal.requestedLeavingTime}
                  </p>
                  <p className="font-mono text-slate-800 dark:text-slate-200">
                    Return: {historyPassModal.expectedReturnDate} {historyPassModal.expectedReturnTime ?? '—'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Actual Exit / Actual Return</p>
                  <p className="font-mono text-slate-800 dark:text-slate-200 mt-0.5">
                    Out: {historyPassModal.actualDepartureTime ? `${historyPassModal.actualDepartureDate} ${historyPassModal.actualDepartureTime}` : '—'}
                  </p>
                  <p className="font-mono text-slate-800 dark:text-slate-200">
                    In: {historyPassModal.actualReturnTime ? `${historyPassModal.actualReturnDate} ${historyPassModal.actualReturnTime}` : '—'}
                  </p>
                </div>
              </div>

              {historyPassModal.cancelReason && (
                <p className="text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-lg px-3 py-2">
                  Cancellation Reason: {historyPassModal.cancelReason}
                </p>
              )}

              <div>
                <h4 className="font-semibold text-slate-900 dark:text-white mb-2">Chronological History & Gate Transactions</h4>
                {historyPassModal.transactions && historyPassModal.transactions.length > 0 ? (
                  <div className="space-y-2">
                    {historyPassModal.transactions.map((t) => (
                      <div key={t.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {t.action} <span className="font-normal text-slate-500">via {t.verificationMethod}</span>
                          </p>
                          <p className="text-slate-600 dark:text-slate-400">By {t.recordedByName}</p>
                          {t.details && <p className="text-slate-500 mt-0.5">{t.details}</p>}
                          {t.geoStatus && <p className="text-slate-500 mt-0.5">Geo: {t.geoStatus}</p>}
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">{t.recordedDate} {t.recordedTime}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-500">No transaction history recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Persistent Student ID QR Modal (Normal Campus Entry) */}
      {showStudentIdModal && activeStudentQr && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">My Student ID QR (Campus Entry)</h3>
              <button type="button" onClick={() => setShowStudentIdModal(false)} className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
              <p className="font-semibold text-slate-900 dark:text-white">
                {user.fullName} ({user.rollNumber ?? user.institutionalId ?? user.loginId})
              </p>
              <p>
                {user.programme ?? user.department ?? 'Student'} · {user.academicYear ?? ''} {user.classSection ? `(${user.classSection})` : ''}
              </p>
            </div>
            <div className="flex justify-center py-2">
              <QrCodeDisplay
                value={activeStudentQr}
                label="Present to Security for Normal Campus Entry"
                size={190}
                allowDownload
                downloadName={`student-id-qr-${user.rollNumber ?? user.loginId}.png`}
              />
            </div>
            <p className="text-[11px] text-slate-500 text-center">
              Persistent Student ID verification token (matches your Profile ID card; no Gate Pass required for normal campus arrival).
            </p>
          </div>
        </div>
      )}

      {/* Records View Switcher: Gate Pass Requests vs Entry, Exit & Return History */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveRecordsTab('passes')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeRecordsTab === 'passes'
                ? 'bg-[#0B1F3F] text-white dark:bg-teal-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Gate Pass Requests ({passes.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveRecordsTab('history')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              activeRecordsTab === 'history'
                ? 'bg-[#0B1F3F] text-white dark:bg-teal-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Entry, Exit &amp; Return History ({gateOperationsHistory.length})
          </button>
        </div>
      </div>

      {activeRecordsTab === 'history' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Operation Type</label>
              <select
                value={historyOpFilter}
                onChange={(e) => setHistoryOpFilter(e.target.value as 'All' | 'Entry' | 'Exit' | 'Return')}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="All">All Operations ({gateOperationsHistory.length})</option>
                <option value="Entry">Entry ({gateOperationsHistory.filter((x) => x.operationType === 'Entry').length})</option>
                <option value="Exit">Exit ({gateOperationsHistory.filter((x) => x.operationType === 'Exit').length})</option>
                <option value="Return">Return ({gateOperationsHistory.filter((x) => x.operationType === 'Return').length})</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">GPS Verification</label>
              <select
                value={historyGeoFilter}
                onChange={(e) => setHistoryGeoFilter(e.target.value as 'All' | 'Geo-Verified' | 'Not Geo-Verified')}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="All">All GPS Statuses</option>
                <option value="Geo-Verified">Geo-Verified Inside Boundary</option>
                <option value="Not Geo-Verified">Not Geo-Verified / Unavailable</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Date</label>
              <input
                type="date"
                value={historyDateFilter}
                onChange={(e) => setHistoryDateFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Search Student / Officer</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Name, Roll ID, Officer..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          </div>

          {loading ? (
            <LoadingState />
          ) : filteredHistory.length === 0 ? (
            <EmptyState
              title="No gate movement records match filters"
              description="Verified campus Entry, Gate Pass Exit, and Gate Pass Return records appear here in chronological order."
            />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Student &amp; Student ID</th>
                      <th className="px-4 py-3">Operation</th>
                      <th className="px-4 py-3">Actual Date &amp; Time</th>
                      <th className="px-4 py-3">Verification Result</th>
                      <th className="px-4 py-3">GPS Verification Status</th>
                      <th className="px-4 py-3">Security Officer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {filteredHistory.map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{h.studentName}</p>
                          <p className="font-mono text-slate-500">
                            {h.rollNumber} · {h.department}{h.classSection ? ` (${h.classSection})` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded font-semibold ${
                              h.operationType === 'Entry'
                                ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                                : h.operationType === 'Exit'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            }`}
                          >
                            {h.operationType}
                          </span>
                          {h.gatePassId && (
                            <p className="text-[11px] font-mono text-slate-500 mt-1">{h.gatePassId}</p>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono text-slate-800 dark:text-slate-200 tabular-nums">
                          <p>{h.actualDate}</p>
                          <p className="text-slate-500">{h.actualTime}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{h.verificationResult}</p>
                          <p className="text-[11px] text-slate-500">Via {h.verificationMethod}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded font-medium ${
                              h.geoVerified
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {h.geoVerified ? 'Geo-Verified' : 'Not Geo-Verified'}
                          </span>
                          {h.geoStatus && <p className="text-[11px] text-slate-500 mt-1">{h.geoStatus}</p>}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{h.securityOfficerName}</p>
                          <p className="text-[11px] font-mono text-slate-500">{h.securityOfficerId}</p>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Status Filter Strip */}
          <div className="flex flex-wrap items-center gap-2">
            {(['All', 'Pending', 'Approved', 'Completed', 'Rejected', 'Cancelled', 'Expired'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-[#0B1F3F] text-white border-[#0B1F3F] dark:bg-teal-600 dark:border-teal-600'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tab} ({counts[tab]})
              </button>
            ))}
          </div>

          {loading ? (
            <LoadingState />
          ) : filteredPasses.length === 0 ? (
            <EmptyState
              title="No gate pass records"
              description={statusFilter === 'All' ? 'Student gate pass requests and exit/return logs will appear here.' : `No ${statusFilter.toLowerCase()} gate pass records found.`}
            />
          ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3">Student & Signature</th>
                  <th className="px-4 py-3">Reason & Authority</th>
                  <th className="px-4 py-3">Planned Exit / Expected Return</th>
                  <th className="px-4 py-3">Actual Exit / Actual Return</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredPasses.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900 dark:text-white">{g.studentName}</p>
                      <p className="text-xs font-mono text-slate-500">{g.rollNumber} · {g.department} ({g.classSection})</p>
                      {g.studentSignature && (
                        g.studentSignature.startsWith('data:image/') ? (
                          <img src={g.studentSignature} alt="Student Signature" className="mt-1 h-7 bg-white rounded border border-slate-200 px-1" />
                        ) : (
                          <p className="mt-0.5 text-xs italic text-slate-600 dark:text-slate-300">Signed: {g.studentSignature}</p>
                        )
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <p className="text-slate-800 dark:text-slate-200">{g.reason}</p>
                      <p className="text-slate-500">To: {g.recipientName}</p>
                      {g.reviewerNote && (
                        <p className="text-slate-600 dark:text-slate-300 mt-0.5">Note: {g.reviewerNote}</p>
                      )}
                      {g.cancelReason && (
                        <p className="text-rose-600 dark:text-rose-400 mt-0.5">{g.cancelReason}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums">
                      <p className="font-mono font-medium text-slate-800 dark:text-slate-200">
                        Exit: {g.leavingDate} · {g.requestedLeavingTime}
                      </p>
                      <p className="font-mono text-slate-600 dark:text-slate-300">
                        Return: {g.expectedReturnDate} · {g.expectedReturnTime ?? '—'}
                      </p>
                      <p className="text-[11px] text-slate-500">Submitted: {formatDateTime(g.createdAt)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs tabular-nums space-y-1.5">
                      {g.actualDepartureTime ? (
                        <div>
                          <p className="font-mono font-semibold text-teal-700 dark:text-teal-400">
                            Actual Exit: {g.actualDepartureDate ?? g.leavingDate} · {g.actualDepartureTime}
                          </p>
                          <p className="text-[11px] text-slate-500">By {g.departureRecorderName}</p>
                          {g.departureGeoStatus && (
                            <p className="text-[11px] text-slate-500">Geo: {g.departureGeoStatus}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-400 block">Exit not recorded</span>
                      )}
                      {g.actualReturnTime ? (
                        <div>
                          <p className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            Actual Return: {g.actualReturnDate ?? g.leavingDate} · {g.actualReturnTime}
                          </p>
                          <p className="text-[11px] text-slate-500">By {g.returnRecorderName}</p>
                          {g.returnGeoStatus && (
                            <p className="text-[11px] text-slate-500">Geo: {g.returnGeoStatus}</p>
                          )}
                        </div>
                      ) : g.actualDepartureTime ? (
                        <span className="text-slate-400 block">Return not logged</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <StatusIndicator status={g.status} />
                      {g.reviewedAt && <p className="text-[11px] text-slate-500 mt-1 tabular-nums">{formatDateTime(g.reviewedAt)}</p>}
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                      {g.status === 'Approved' && g.qrToken && (
                        <button
                          type="button"
                          onClick={() => setQrPassModal(g)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-teal-600 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          <span>QR Pass</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setHistoryPassModal(g)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>History</span>
                      </button>
                      {g.status === 'Pending' && (g.studentUserId === user.id || user.baseRole === 'Super Admin') && (
                        <button
                          type="button"
                          onClick={() => {
                            setCancellingPass({ id: g.id, leavingDate: g.leavingDate });
                            setCancelReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded border border-rose-300 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          <span>Cancel</span>
                        </button>
                      )}
                      {g.status === 'Pending' &&
                        user.baseRole !== 'Security Personnel' &&
                        g.studentUserId !== user.id &&
                        (g.recipientId === user.id || user.baseRole === 'HOD' || user.baseRole === 'Super Admin') && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setDecidingPass({ id: g.id, studentName: g.studentName, decision: 'Approved' });
                                setDecisionNote('');
                              }}
                              className="px-2.5 py-1 text-xs rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDecidingPass({ id: g.id, studentName: g.studentName, decision: 'Rejected' });
                                setDecisionNote('');
                              }}
                              className="px-2.5 py-1 text-xs rounded bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      {g.status === 'Approved' && !g.actualDepartureTime && canRecordDeparture && (
                        <button
                          type="button"
                          onClick={() => {
                            const nowIst = getNowKolkata();
                            setManualLogPass({ id: g.id, studentName: g.studentName, mode: 'EXIT' });
                            setManualLogDate(nowIst.date);
                            setManualLogTime(nowIst.time);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-[#0B1F3F] text-white cursor-pointer"
                        >
                          <DoorOpen className="w-3.5 h-3.5" />
                          <span>Log Exit</span>
                        </button>
                      )}
                      {g.status === 'Approved' && g.actualDepartureTime && !g.actualReturnTime && canRecordDeparture && (
                        <button
                          type="button"
                          onClick={() => {
                            const nowIst = getNowKolkata();
                            setManualLogPass({ id: g.id, studentName: g.studentName, mode: 'RETURN' });
                            setManualLogDate(nowIst.date);
                            setManualLogTime(nowIst.time);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                        >
                          <LogIn className="w-3.5 h-3.5" />
                          <span>Log Return</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
}
