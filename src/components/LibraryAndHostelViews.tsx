import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Barcode,
  BarChart3,
  BedDouble,
  BookOpen,
  CheckCircle2,
  DoorOpen,
  Edit3,
  Inbox,
  LogIn,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatDateTime, useKolkataNow } from '../lib/api';
import type {
  AuthUser,
  HostelEntryExitItem,
  HostelRoomItem,
  HostelStudentRecord,
  LibraryBookItem,
  LibraryCopyItem,
  LibraryReportSummary,
  LibraryReservationItem,
  LibraryTransactionItem,
} from '../shared/types';
import { EmptyState, ErrorBanner, LoadingState, StatusIndicator, SuccessBanner } from './StatusBadge';
import {
  addDaysToDateStr,
  getNowKolkata,
  getSuggestedNextKolkataSlot,
  validateActualHostelReturn,
  validateHostelSchedule,
  validateLibraryDates,
} from '../shared/dateTimeValidation';

const LIBRARY_CATEGORIES = [
  'Computer Science and IT',
  'Artificial Intelligence and Machine Learning',
  'Databases',
  'Mathematics and Statistics',
  'Commerce and Accounting',
  'Economics',
  'Business Administration',
  'Finance and Banking',
  'Marketing and Human Resources',
  'Business Law',
  'English Literature',
  'History and Political Science',
  'Psychology and Sociology',
  'Environmental Studies',
  'General Science',
  'Fiction',
  'Mystery and Thriller',
  'Fantasy and Science Fiction',
  'Biographies',
  'Self-development',
  'Motivational books',
  'History and Culture',
  'General Knowledge',
  'Competitive Examinations',
  'Art and Creativity',
  'Travel and Adventure',
  'Short Stories',
  'Poetry',
];

const LIBRARY_LANGUAGES = ['English', 'Tamil', 'French', 'Sanskrit', 'Hindi'];

// ==========================================
// 1. LIBRARY MANAGEMENT VIEW
// ==========================================

export function LibraryView({ user: _user }: { user: AuthUser }) {
  const [tab, setTab] = useState<'catalog' | 'my-borrowing' | 'manage' | 'reports'>('catalog');
  const [canManageLibrary, setCanManageLibrary] = useState(false);
  const [canViewReports, setCanViewReports] = useState(false);
  const [isReadOnlyAdmin, setIsReadOnlyAdmin] = useState(false);
  const [books, setBooks] = useState<LibraryBookItem[]>([]);
  const [myTx, setMyTx] = useState<LibraryTransactionItem[]>([]);
  const [myRes, setMyRes] = useState<LibraryReservationItem[]>([]);
  const [allTx, setAllTx] = useState<LibraryTransactionItem[]>([]);
  const [allRes, setAllRes] = useState<LibraryReservationItem[]>([]);
  const [borrowers, setBorrowers] = useState<Array<{ id: string; fullName: string; role: string; code: string | null }>>([]);
  const [reportSummary, setReportSummary] = useState<LibraryReportSummary | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [languageFilter, setLanguageFilter] = useState('All');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [departmentFilter, setDepartmentFilter] = useState('All');
  const [programmeTypeFilter, setProgrammeTypeFilter] = useState('All');
  const [availabilityFilter, setAvailabilityFilter] = useState<'All' | 'Available' | 'Unavailable'>('All');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Librarian Book Add/Edit form
  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(null);
  const [bookTitle, setBookTitle] = useState('');
  const [bookAuthor, setBookAuthor] = useState('');
  const [bookCategory, setBookCategory] = useState(LIBRARY_CATEGORIES[0]);
  const [bookLanguage, setBookLanguage] = useState('English');
  const [bookSubject, setBookSubject] = useState('');
  const [bookDepartment, setBookDepartment] = useState('');
  const [bookProgrammeType, setBookProgrammeType] = useState<'General' | 'Aided' | 'Self-Finance'>('General');
  const [bookIsbn, setBookIsbn] = useState('');
  const [bookKeywords, setBookKeywords] = useState('');
  const [bookDescription, setBookDescription] = useState('');
  const [bookShelf, setBookShelf] = useState('General Stack');
  const [bookCopies, setBookCopies] = useState('5');
  const [bookCustomCodes, setBookCustomCodes] = useState('');

  // Physical Copy Management modal
  const [copyModalBook, setCopyModalBook] = useState<LibraryBookItem | null>(null);
  const [copyList, setCopyList] = useState<LibraryCopyItem[]>([]);
  const [newCopyCode, setNewCopyCode] = useState('');
  const [newCopyShelf, setNewCopyShelf] = useState('');
  const [newCopyNotes, setNewCopyNotes] = useState('');

  // Issue Book form
  const issueFormRef = useRef<HTMLFormElement | null>(null);
  const [issueBookId, setIssueBookId] = useState('');
  const [issueCopyId, setIssueCopyId] = useState('');
  const [issueUserId, setIssueUserId] = useState('');
  const [issueDueDate, setIssueDueDate] = useState(() => addDaysToDateStr(getNowKolkata().date, 14));
  const [resActionBusyId, setResActionBusyId] = useState<string | null>(null);

  // Return / Condition & Renew modals
  const [returnTarget, setReturnTarget] = useState<LibraryTransactionItem | null>(null);
  const [returnDateInput, setReturnDateInput] = useState(() => getNowKolkata().date);
  const [returnCondition, setReturnCondition] = useState<'Good' | 'Damaged' | 'Lost'>('Good');
  const [returnNotes, setReturnNotes] = useState('');

  const [renewTarget, setRenewTarget] = useState<LibraryTransactionItem | null>(null);
  const [renewDueDate, setRenewDueDate] = useState('');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        isLibrarian: boolean;
        canManageLibrary?: boolean;
        canViewReports?: boolean;
        isReadOnlyAdmin?: boolean;
        books: LibraryBookItem[];
        myTransactions: LibraryTransactionItem[];
        myReservations: LibraryReservationItem[];
        allTransactions: LibraryTransactionItem[];
        allReservations: LibraryReservationItem[];
        borrowers: Array<{ id: string; fullName: string; role: string; code: string | null }>;
        reportSummary?: LibraryReportSummary | null;
      }>('/api/library/overview');

      const managerFlag = Boolean(res.canManageLibrary ?? res.isLibrarian);
      const reportFlag = Boolean(res.canViewReports ?? managerFlag);
      const roFlag = Boolean(res.isReadOnlyAdmin);

      setCanManageLibrary(managerFlag);
      setCanViewReports(reportFlag);
      setIsReadOnlyAdmin(roFlag);
      setBooks(res.books);
      setMyTx(res.myTransactions);
      setMyRes(res.myReservations);
      setAllTx(res.allTransactions);
      setAllRes(res.allReservations);
      setBorrowers(res.borrowers);
      setReportSummary(res.reportSummary ?? null);

      if (!managerFlag && tab === 'manage') setTab('catalog');
      if (!reportFlag && tab === 'reports') setTab('catalog');

      const availBook = res.books.find((b) => b.availableCopies > 0);
      if (availBook && !issueBookId) setIssueBookId(availBook.id);
      if (res.borrowers[0] && !issueUserId) setIssueUserId(res.borrowers[0].id);

      if (copyModalBook) {
        const refreshed = res.books.find((b) => b.id === copyModalBook.id);
        if (refreshed?.copies) setCopyList(refreshed.copies);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Library Management.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const selectedIssueBook = useMemo(
    () => books.find((b) => b.id === issueBookId) ?? null,
    [books, issueBookId]
  );

  const availableCopiesForIssue = useMemo(
    () => (selectedIssueBook?.copies ?? []).filter((c) => c.status === 'Available'),
    [selectedIssueBook]
  );

  useEffect(() => {
    if (availableCopiesForIssue.length > 0 && !availableCopiesForIssue.some((c) => c.id === issueCopyId)) {
      setIssueCopyId(availableCopiesForIssue[0].id);
    } else if (availableCopiesForIssue.length === 0) {
      setIssueCopyId('');
    }
  }, [issueBookId, availableCopiesForIssue]);

  function resetBookForm() {
    setEditingBookId(null);
    setBookTitle('');
    setBookAuthor('');
    setBookCategory(LIBRARY_CATEGORIES[0]);
    setBookLanguage('English');
    setBookSubject('');
    setBookDepartment('');
    setBookProgrammeType('General');
    setBookIsbn('');
    setBookKeywords('');
    setBookDescription('');
    setBookShelf('General Stack');
    setBookCopies('5');
    setBookCustomCodes('');
  }

  function startEditBook(book: LibraryBookItem) {
    setEditingBookId(book.id);
    setBookTitle(book.title);
    setBookAuthor(book.author);
    setBookCategory(book.category);
    setBookLanguage(book.language || 'English');
    setBookSubject(book.subject || '');
    setBookDepartment(book.department || '');
    setBookProgrammeType(
      book.programmeType === 'Aided' || book.programmeType === 'Self-Finance' ? book.programmeType : 'General'
    );
    setBookIsbn(book.isbn || '');
    setBookKeywords(book.keywords || '');
    setBookDescription(book.description || '');
    setBookCustomCodes('');
    setTab('manage');
  }

  async function handleSaveBook(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      if (editingBookId) {
        await apiFetch(`/api/library/books/${editingBookId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            title: bookTitle,
            author: bookAuthor,
            category: bookCategory,
            language: bookLanguage,
            subject: bookSubject || null,
            department: bookDepartment || null,
            programmeType: bookProgrammeType,
            isbn: bookIsbn || null,
            keywords: bookKeywords || null,
            description: bookDescription || null,
          }),
        });
        setSuccess(`Updated catalogue entry "${bookTitle}".`);
      } else {
        const parsedCodes = bookCustomCodes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        await apiFetch('/api/library/books', {
          method: 'POST',
          body: JSON.stringify({
            title: bookTitle,
            author: bookAuthor,
            category: bookCategory,
            language: bookLanguage,
            subject: bookSubject || null,
            department: bookDepartment || null,
            programmeType: bookProgrammeType,
            isbn: bookIsbn || null,
            keywords: bookKeywords || null,
            description: bookDescription || null,
            shelfLocation: bookShelf || 'General Stack',
            totalCopies: Math.max(1, Number(bookCopies) || parsedCodes.length || 1),
            copyCodes: parsedCodes.length > 0 ? parsedCodes : undefined,
          }),
        });
        setSuccess(`Added "${bookTitle}" and physical copies to library inventory.`);
      }
      resetBookForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save book record.');
    }
  }

  async function handleDeleteBook(book: LibraryBookItem) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/library/books/${book.id}`, { method: 'DELETE' });
      setConfirmDeleteBookId(null);
      setSuccess(`Removed "${book.title}" from the catalogue.`);
      await loadData();
    } catch (err) {
      setConfirmDeleteBookId(null);
      setError(err instanceof Error ? err.message : 'Failed to delete book.');
    }
  }

  async function openCopyManager(book: LibraryBookItem) {
    setError(null);
    setCopyModalBook(book);
    setNewCopyCode('');
    setNewCopyShelf('');
    setNewCopyNotes('');
    try {
      const res = await apiFetch<{ copies: LibraryCopyItem[] }>(`/api/library/books/${book.id}/copies`);
      setCopyList(res.copies);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load physical copies.');
    }
  }

  async function handleAddCopy(e: React.FormEvent) {
    e.preventDefault();
    if (!copyModalBook) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/library/books/${copyModalBook.id}/copies`, {
        method: 'POST',
        body: JSON.stringify({
          copyCode: newCopyCode,
          shelfLocation: newCopyShelf || 'General Stack',
          conditionNotes: newCopyNotes || null,
        }),
      });
      setSuccess(`Added physical copy ${newCopyCode.trim().toUpperCase()}.`);
      setNewCopyCode('');
      setNewCopyNotes('');
      const refreshed = await apiFetch<{ copies: LibraryCopyItem[] }>(`/api/library/books/${copyModalBook.id}/copies`);
      setCopyList(refreshed.copies);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add physical copy.');
    }
  }

  async function handleUpdateCopyStatus(copy: LibraryCopyItem, status: 'Available' | 'Damaged' | 'Lost') {
    if (!copyModalBook) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/library/copies/${copy.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccess(`Updated copy ${copy.copyCode} to ${status}.`);
      const refreshed = await apiFetch<{ copies: LibraryCopyItem[] }>(`/api/library/books/${copyModalBook.id}/copies`);
      setCopyList(refreshed.copies);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update copy status.');
    }
  }

  async function handleDeleteCopy(copy: LibraryCopyItem) {
    if (!copyModalBook) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/api/library/copies/${copy.id}`, { method: 'DELETE' });
      setSuccess(`Deleted unused physical copy ${copy.copyCode}.`);
      const refreshed = await apiFetch<{ copies: LibraryCopyItem[] }>(`/api/library/books/${copyModalBook.id}/copies`);
      setCopyList(refreshed.copies);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete copy.');
    }
  }

  async function handleReserve(bookId: string) {
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/library/reservations', {
        method: 'POST',
        body: JSON.stringify({ bookId }),
      });
      setSuccess('Book reservation request submitted.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reservation failed.');
    }
  }

  async function handleIssue(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const liveNow = getNowKolkata();
    const libErr = validateLibraryDates({ issueDate: liveNow.date, dueDate: issueDueDate, requireDueNotPast: true, now: liveNow });
    if (libErr) {
      setError(libErr);
      return;
    }
    try {
      const res = await apiFetch<{ id: string; copyCode: string }>('/api/library/issue', {
        method: 'POST',
        body: JSON.stringify({
          bookId: issueBookId,
          copyId: issueCopyId || undefined,
          borrowerUserId: issueUserId,
          issueDate: liveNow.date,
          dueDate: issueDueDate,
        }),
      });
      setSuccess(`Copy ${res.copyCode} issued and availability updated.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue book.');
    }
  }

  async function handleConfirmReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTarget) return;
    setError(null);
    setSuccess(null);
    const liveNow = getNowKolkata();
    const dateErr = validateLibraryDates({
      issueDate: returnTarget.issueDate,
      returnDate: returnDateInput,
      requireDueNotPast: false,
      now: liveNow,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    try {
      await apiFetch(`/api/library/transactions/${returnTarget.id}/return`, {
        method: 'PATCH',
        body: JSON.stringify({
          returnDate: returnDateInput,
          returnCondition,
          conditionNotes: returnNotes || null,
        }),
      });
      setSuccess(`Recorded ${returnCondition === 'Good' ? 'return' : returnCondition.toLowerCase()} for "${returnTarget.bookTitle}".`);
      setReturnTarget(null);
      setReturnNotes('');
      setReturnCondition('Good');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Return failed.');
    }
  }

  async function handleConfirmRenew(e: React.FormEvent) {
    e.preventDefault();
    if (!renewTarget) return;
    setError(null);
    setSuccess(null);
    const liveNow = getNowKolkata();
    const dateErr = validateLibraryDates({
      issueDate: renewTarget.issueDate,
      dueDate: renewDueDate,
      requireDueNotPast: true,
      now: liveNow,
    });
    if (dateErr) {
      setError(dateErr);
      return;
    }
    if (renewDueDate <= renewTarget.dueDate) {
      setError(`New due date must be later than current due date (${renewTarget.dueDate}).`);
      return;
    }
    try {
      await apiFetch(`/api/library/transactions/${renewTarget.id}/renew`, {
        method: 'PATCH',
        body: JSON.stringify({ newDueDate: renewDueDate }),
      });
      setSuccess(`Renewed "${renewTarget.bookTitle}" until ${renewDueDate}.`);
      setRenewTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to renew book.');
    }
  }

  async function handleReservationStatus(resId: string, status: 'Approved' | 'Rejected' | 'Fulfilled' | 'Cancelled') {
    setError(null);
    setSuccess(null);
    setResActionBusyId(resId);
    try {
      await apiFetch(`/api/library/reservations/${resId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (status === 'Approved') {
        setSuccess('Reservation approved. Physical copy has NOT been issued yet — use "Issue hard copy to this user" when handing over the book.');
      } else if (status === 'Rejected') {
        setSuccess('Reservation request rejected and recorded in reservation history.');
      } else {
        setSuccess(`Reservation ${status.toLowerCase()}.`);
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update reservation.');
    } finally {
      setResActionBusyId(null);
    }
  }

  function prefillIssueFromReservation(r: LibraryReservationItem) {
    setIssueBookId(r.bookId);
    setIssueUserId(r.requesterUserId);
    setTab('manage');
    setTimeout(() => {
      issueFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  }

  const filterCategories = useMemo(
    () => ['All', ...Array.from(new Set(books.map((b) => b.category))).sort()],
    [books]
  );
  const filterLanguages = useMemo(
    () => ['All', ...Array.from(new Set(books.map((b) => b.language || 'English'))).sort()],
    [books]
  );
  const filterSubjects = useMemo(
    () => ['All', ...Array.from(new Set(books.map((b) => b.subject).filter((s): s is string => Boolean(s)))).sort()],
    [books]
  );
  const filterDepartments = useMemo(
    () => ['All', ...Array.from(new Set(books.map((b) => b.department).filter((d): d is string => Boolean(d)))).sort()],
    [books]
  );

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return books.filter((b) => {
      if (categoryFilter !== 'All' && b.category !== categoryFilter) return false;
      if (languageFilter !== 'All' && (b.language || 'English') !== languageFilter) return false;
      if (subjectFilter !== 'All' && b.subject !== subjectFilter) return false;
      if (departmentFilter !== 'All' && b.department !== departmentFilter) return false;
      if (programmeTypeFilter !== 'All' && (b.programmeType || 'General') !== programmeTypeFilter) return false;
      if (availabilityFilter === 'Available' && b.availableCopies <= 0) return false;
      if (availabilityFilter === 'Unavailable' && b.availableCopies > 0) return false;
      if (!q) return true;
      const haystack = [
        b.id,
        b.title,
        b.author,
        b.isbn ?? '',
        b.category,
        b.language,
        b.subject ?? '',
        b.department ?? '',
        b.keywords ?? '',
        b.description ?? '',
        ...(b.copyCodes ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [books, searchQuery, categoryFilter, languageFilter, subjectFilter, departmentFilter, programmeTypeFilter, availabilityFilter]);

  const myOverdueTx = myTx.filter((t) => t.isOverdue);
  const myDueSoonTx = myTx.filter((t) => t.isDueSoon);
  const allOverdueCount = allTx.filter((t) => t.isOverdue).length;
  const allDueSoonCount = allTx.filter((t) => t.isDueSoon).length;
  const pendingReservations = useMemo(() => allRes.filter((r) => r.status === 'Pending'), [allRes]);
  const approvedReservations = useMemo(() => allRes.filter((r) => r.status === 'Approved'), [allRes]);
  const liveTodayIst = getNowKolkata().date;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Library Management</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {isReadOnlyAdmin
              ? 'Read-only catalogue browsing, circulation monitoring, and institutional library reports'
              : 'Search library books, inspect physical copy barcodes, reserve titles, and track borrowing history'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button type="button" onClick={() => setTab('catalog')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'catalog' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          Book Catalog ({books.length})
        </button>
        {!isReadOnlyAdmin && (
          <button type="button" onClick={() => setTab('my-borrowing')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'my-borrowing' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            My Issued Books & Reservations ({myTx.length + myRes.filter((r) => r.status === 'Pending' || r.status === 'Approved').length})
          </button>
        )}
        {canManageLibrary && (
          <button type="button" onClick={() => setTab('manage')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer inline-flex items-center gap-1.5 ${tab === 'manage' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            <span>Librarian Operations</span>
            {pendingReservations.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-500 text-white tabular-nums">
                {pendingReservations.length}
              </span>
            )}
          </button>
        )}
        {canViewReports && (
          <button type="button" onClick={() => setTab('reports')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer inline-flex items-center gap-1.5 ${tab === 'reports' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            <BarChart3 className="w-3.5 h-3.5" /> Reports
          </button>
        )}
      </div>

      {isReadOnlyAdmin && (
        <div className="px-4 py-2.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/30 text-xs text-sky-900 dark:text-sky-200">
          Administrator view is <strong>read-only</strong>. Catalogue editing, physical copy management, issue/return, renewal, lost/damaged updates, and reservation management are restricted exclusively to the Librarian.
        </div>
      )}

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {/* Prominent Librarian Pending Reservation Requests section placed near the TOP before catalogue & operations */}
      {!loading && canManageLibrary && (tab === 'catalog' || tab === 'manage') && (
        <section
          aria-label="Pending Reservation Requests"
          className={`rounded-xl border overflow-hidden ${
            pendingReservations.length > 0
              ? 'border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-amber-950/20'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
          }`}
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white/80 dark:bg-slate-900/80">
            <div className="flex items-center gap-2.5">
              <Inbox className={`w-4 h-4 shrink-0 ${pendingReservations.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500'}`} />
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                Pending Reservation Requests
              </h2>
              <span
                data-testid="pending-reservation-count"
                className={`px-2 py-0.5 text-xs font-bold rounded-md tabular-nums ${
                  pendingReservations.length > 0
                    ? 'bg-amber-500 text-white'
                    : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {pendingReservations.length} pending
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Approving a request does not issue a physical copy automatically.
            </p>
          </div>

          {pendingReservations.length === 0 ? (
            <div className="px-4 sm:px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
              No pending reservation requests right now. New student requests will appear here immediately.
            </div>
          ) : (
            <>
              {/* Mobile card layout */}
              <div className="divide-y divide-amber-200/70 dark:divide-slate-800 sm:hidden">
                {pendingReservations.map((r) => (
                  <div key={r.id} className="p-4 space-y-2.5 bg-white dark:bg-slate-900">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">{r.requesterName}</p>
                        <p className="text-xs font-mono text-slate-500 dark:text-slate-400">ID: {r.requesterCode || r.requesterUserId}</p>
                      </div>
                      <StatusIndicator status={r.status} />
                    </div>
                    <div className="text-xs space-y-0.5">
                      <p className="font-medium text-slate-800 dark:text-slate-200">{r.bookTitle}</p>
                      <p className="text-slate-500 dark:text-slate-400 tabular-nums">Requested: {formatDateTime(r.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={resActionBusyId === r.id}
                        onClick={() => handleReservationStatus(r.id, 'Approved')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={resActionBusyId === r.id}
                        onClick={() => handleReservationStatus(r.id, 'Rejected')}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table layout */}
              <div className="hidden sm:block overflow-x-auto bg-white dark:bg-slate-900">
                <table className="w-full text-xs text-left">
                  <thead className="bg-amber-50/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Student Name</th>
                      <th className="px-4 py-2.5">Student ID</th>
                      <th className="px-4 py-2.5">Book Title</th>
                      <th className="px-4 py-2.5">Request Date</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {pendingReservations.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{r.requesterName}</td>
                        <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-400">{r.requesterCode || r.requesterUserId}</td>
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-200">{r.bookTitle}</td>
                        <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-400">{formatDateTime(r.createdAt)}</td>
                        <td className="px-4 py-3"><StatusIndicator status={r.status} /></td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            disabled={resActionBusyId === r.id}
                            onClick={() => handleReservationStatus(r.id, 'Approved')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={resActionBusyId === r.id}
                            onClick={() => handleReservationStatus(r.id, 'Rejected')}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {approvedReservations.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 bg-emerald-50/40 dark:bg-emerald-950/10 px-4 sm:px-5 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-200">
                  Approved — Awaiting Physical Handover ({approvedReservations.length})
                </p>
                <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                  Copies remain available until physically issued at the desk.
                </p>
              </div>
              <div className="divide-y divide-emerald-200/70 dark:divide-emerald-900/50">
                {approvedReservations.map((r) => (
                  <div key={r.id} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-medium text-slate-900 dark:text-white">{r.requesterName}</span>
                      <span className="font-mono text-slate-500 ml-1.5">({r.requesterCode || r.requesterUserId})</span>
                      <span className="text-slate-600 dark:text-slate-300"> — {r.bookTitle}</span>
                      <span className="text-slate-500 ml-1.5 tabular-nums">· {formatDateTime(r.createdAt)}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <StatusIndicator status="Approved" />
                      <button
                        type="button"
                        onClick={() => prefillIssueFromReservation(r)}
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer"
                      >
                        Issue hard copy to this user
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {loading ? (
        <LoadingState />
      ) : tab === 'catalog' ? (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, author, ISBN, barcode / copy ID, or keywords..."
                className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <select value={languageFilter} onChange={(e) => setLanguageFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Languages</option>
                {filterLanguages.filter((l) => l !== 'All').map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Categories</option>
                {filterCategories.filter((c) => c !== 'All').map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={subjectFilter} onChange={(e) => setSubjectFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Subjects</option>
                {filterSubjects.filter((s) => s !== 'All').map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={departmentFilter} onChange={(e) => setDepartmentFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Departments</option>
                {filterDepartments.filter((d) => d !== 'All').map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select value={programmeTypeFilter} onChange={(e) => setProgrammeTypeFilter(e.target.value)} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Streams</option>
                <option value="Aided">Aided</option>
                <option value="Self-Finance">Self-Finance</option>
                <option value="General">General</option>
              </select>
              <select value={availabilityFilter} onChange={(e) => setAvailabilityFilter(e.target.value as 'All' | 'Available' | 'Unavailable')} className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                <option value="All">All Status</option>
                <option value="Available">Available Only</option>
                <option value="Unavailable">Unavailable Only</option>
              </select>
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>Showing <strong>{filteredBooks.length}</strong> of {books.length} titles</span>
              {(searchQuery || categoryFilter !== 'All' || languageFilter !== 'All' || subjectFilter !== 'All' || departmentFilter !== 'All' || programmeTypeFilter !== 'All' || availabilityFilter !== 'All') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('All');
                    setLanguageFilter('All');
                    setSubjectFilter('All');
                    setDepartmentFilter('All');
                    setProgrammeTypeFilter('All');
                    setAvailabilityFilter('All');
                  }}
                  className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>

          {filteredBooks.length === 0 ? (
            <EmptyState
              title="No matching books found"
              description="Try adjusting your search keywords, language, category, or availability filters."
            />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Title, ISBN & Barcodes</th>
                      <th className="px-4 py-3">Author</th>
                      <th className="px-4 py-3">Category / Lang</th>
                      <th className="px-4 py-3">Dept / Stream</th>
                      <th className="px-4 py-3">Available / Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {filteredBooks.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{b.title}</p>
                          <p className="text-[11px] font-mono text-slate-500">{b.isbn ? `ISBN: ${b.isbn}` : 'ISBN: Not verified'}</p>
                          {b.copyCodes.length > 0 && (
                            <p className="text-[10px] font-mono text-slate-400 truncate max-w-xs" title={b.copyCodes.join(', ')}>
                              {b.copyCodes.slice(0, 2).join(', ')}{b.copyCodes.length > 2 ? ` +${b.copyCodes.length - 2}` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">{b.author}</td>
                        <td className="px-4 py-3 text-xs">
                          <p>{b.category}</p>
                          <p className="text-[11px] text-slate-500">{b.language}{b.subject ? ` · ${b.subject}` : ''}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p>{b.department ?? 'General'}</p>
                          <p className="text-[11px] text-slate-500">{b.programmeType}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums">
                          {b.availableCopies} / {b.totalCopies}
                          {b.lostDamagedCopies > 0 && <span className="block text-[10px] text-amber-600">{b.lostDamagedCopies} lost/dmg</span>}
                        </td>
                        <td className="px-4 py-3">
                          <StatusIndicator status={b.availableCopies > 0 ? 'Available' : 'Unavailable'} />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          {canManageLibrary && (
                            <>
                              <button type="button" onClick={() => openCopyManager(b)} className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" title="Manage physical copies">
                                <Barcode className="w-3.5 h-3.5" />
                              </button>
                              <button type="button" onClick={() => startEditBook(b)} className="p-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer" title="Edit book">
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {!isReadOnlyAdmin && (
                            <button type="button" onClick={() => handleReserve(b.id)} className="px-3 py-1 text-xs font-medium rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer">
                              Reserve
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
        </div>
      ) : tab === 'my-borrowing' ? (
        <div className="space-y-6">
          {(myOverdueTx.length > 0 || myDueSoonTx.length > 0) && (
            <div className={`p-4 rounded-xl border text-xs flex items-start gap-2.5 ${myOverdueTx.length > 0 ? 'bg-rose-50 border-rose-200 text-rose-900 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-200' : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200'}`}>
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                {myOverdueTx.length > 0 && <p className="font-semibold">{myOverdueTx.length} overdue book(s) require immediate return.</p>}
                {myDueSoonTx.length > 0 && <p>{myDueSoonTx.length} borrowed book(s) are due within 3 days (IST).</p>}
              </div>
            </div>
          )}

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">My Issued Books & Borrowing History</h2>
            {myTx.length === 0 ? (
              <EmptyState title="No personal borrowing records" description="Books issued to your account, return deadlines, and past returns will appear here." />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-4 py-3">Book & Copy</th>
                        <th className="px-4 py-3">Issue Date</th>
                        <th className="px-4 py-3">Return Deadline</th>
                        <th className="px-4 py-3">Return Date</th>
                        <th className="px-4 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {myTx.map((t) => (
                        <tr key={t.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900 dark:text-white">{t.bookTitle}</p>
                            <p className="text-xs text-slate-500">{t.bookAuthor}{t.copyCode ? ` · ${t.copyCode}` : ''}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{t.issueDate}</td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">
                            {t.dueDate}
                            {t.isOverdue && <span className="block text-rose-600 font-semibold">{t.overdueDays}d overdue</span>}
                            {t.isDueSoon && <span className="block text-amber-600 font-semibold">Due in {t.daysUntilDue}d</span>}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs tabular-nums">{t.returnDate ?? 'Not returned'}</td>
                          <td className="px-4 py-3"><StatusIndicator status={t.status === 'Returned' ? 'Completed' : t.status === 'Overdue' || t.status === 'Lost' || t.status === 'Damaged' ? 'Rejected' : 'Active'} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">My Reservations</h2>
            {myRes.length === 0 ? (
              <EmptyState title="No active reservations" description="Reserve a book from the catalog to request hold availability." />
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800">
                {myRes.map((r) => (
                  <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium text-slate-900 dark:text-white">{r.bookTitle}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        Requested {formatDateTime(r.createdAt)}
                        {r.updatedAt && r.updatedAt !== r.createdAt ? ` · Updated ${formatDateTime(r.updatedAt)}` : ''}
                      </p>
                      {r.status === 'Approved' && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400">
                          Approved — visit the library desk to collect an available physical copy.
                        </p>
                      )}
                      {r.status === 'Fulfilled' && (
                        <p className="text-xs text-slate-500">
                          Fulfilled — physical copy issued to your account.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <StatusIndicator status={r.status} />
                      {r.status === 'Pending' && (
                        <button type="button" onClick={() => handleReservationStatus(r.id, 'Cancelled')} className="text-xs text-rose-600 hover:underline cursor-pointer">Cancel</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : tab === 'manage' && canManageLibrary ? (
        <div className="space-y-6">
          {(allOverdueCount > 0 || allDueSoonCount > 0) && (
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Circulation alerts (IST): <strong>{allOverdueCount}</strong> overdue loan(s) and <strong>{allDueSoonCount}</strong> due within 3 days.</span>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleSaveBook} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-teal-600" />
                  {editingBookId ? 'Edit Catalogue Entry' : 'Add Book to Inventory'}
                </h2>
                {editingBookId && (
                  <button type="button" onClick={resetBookForm} className="text-xs text-slate-500 hover:underline cursor-pointer">Cancel edit</button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input type="text" value={bookTitle} onChange={(e) => setBookTitle(e.target.value)} placeholder="Book Title *" required className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="text" value={bookAuthor} onChange={(e) => setBookAuthor(e.target.value)} placeholder="Author *" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <select value={bookCategory} onChange={(e) => setBookCategory(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {LIBRARY_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <select value={bookLanguage} onChange={(e) => setBookLanguage(e.target.value)} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {LIBRARY_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
                <select value={bookProgrammeType} onChange={(e) => setBookProgrammeType(e.target.value as 'General' | 'Aided' | 'Self-Finance')} className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="General">General</option>
                  <option value="Aided">Aided</option>
                  <option value="Self-Finance">Self-Finance</option>
                </select>
                <input type="text" value={bookSubject} onChange={(e) => setBookSubject(e.target.value)} placeholder="Subject (optional)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="text" value={bookDepartment} onChange={(e) => setBookDepartment(e.target.value)} placeholder="Department (optional)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="text" value={bookIsbn} onChange={(e) => setBookIsbn(e.target.value)} placeholder="Verified ISBN only (optional)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                {!editingBookId && (
                  <input type="number" min={1} value={bookCopies} onChange={(e) => setBookCopies(e.target.value)} placeholder="Physical Copies *" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                )}
                {!editingBookId && (
                  <>
                    <input type="text" value={bookShelf} onChange={(e) => setBookShelf(e.target.value)} placeholder="Shelf Location" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                    <input type="text" value={bookCustomCodes} onChange={(e) => setBookCustomCodes(e.target.value)} placeholder="Custom Barcodes (comma-sep., opt.)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                  </>
                )}
                <input type="text" value={bookKeywords} onChange={(e) => setBookKeywords(e.target.value)} placeholder="Search Keywords (comma-separated)" className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <textarea rows={2} value={bookDescription} onChange={(e) => setBookDescription(e.target.value)} placeholder="Short Description (optional)" className="sm:col-span-2 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">
                <Plus className="w-3.5 h-3.5" /> {editingBookId ? 'Save Changes' : 'Add Book Record'}
              </button>
            </form>

            <form ref={issueFormRef} onSubmit={handleIssue} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <h2 className="text-base font-semibold">Issue hard copy to this user</h2>
              <div className="space-y-3">
                <select value={issueBookId} onChange={(e) => setIssueBookId(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {books.filter((b) => b.availableCopies > 0).length === 0 ? (
                    <option value="">No available books in inventory</option>
                  ) : (
                    books.filter((b) => b.availableCopies > 0).map((b) => (
                      <option key={b.id} value={b.id}>{b.title} ({b.availableCopies}/{b.totalCopies} avail.)</option>
                    ))
                  )}
                </select>
                {availableCopiesForIssue.length > 0 && (
                  <select value={issueCopyId} onChange={(e) => setIssueCopyId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono">
                    {availableCopiesForIssue.map((c) => (
                      <option key={c.id} value={c.id}>{c.copyCode}{c.shelfLocation ? ` · ${c.shelfLocation}` : ''}</option>
                    ))}
                  </select>
                )}
                <select value={issueUserId} onChange={(e) => setIssueUserId(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {borrowers.map((br) => (
                    <option key={br.id} value={br.id}>{br.fullName} ({br.role}{br.code ? ` · ${br.code}` : ''})</option>
                  ))}
                </select>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">Return Due Date (IST) *</label>
                  <input type="date" min={liveTodayIst} value={issueDueDate} onChange={(e) => setIssueDueDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                </div>
              </div>
              <button type="submit" disabled={!issueBookId} className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer">
                Issue Book Copy
              </button>
            </form>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Transactions, Renewals, Returns & Lost/Damaged ({allTx.length})</h3>
            </div>
            {allTx.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No library issue or return transactions recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Borrower</th>
                      <th className="px-4 py-2.5">Book & Barcode</th>
                      <th className="px-4 py-2.5">Issued → Due</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {allTx.map((t) => {
                      const isActive = t.status === 'Issued' || t.status === 'Overdue';
                      return (
                        <tr key={t.id}>
                          <td className="px-4 py-2.5">
                            <p className="font-medium">{t.borrowerName}</p>
                            <p className="font-mono text-slate-500">{t.borrowerCode ?? '—'}</p>
                          </td>
                          <td className="px-4 py-2.5">
                            <p className="font-medium">{t.bookTitle}</p>
                            <p className="font-mono text-slate-500">{t.copyCode ?? '—'}{t.renewCount ? ` · Renewed ${t.renewCount}x` : ''}</p>
                          </td>
                          <td className="px-4 py-2.5 font-mono tabular-nums">
                            {t.issueDate} → {t.dueDate}
                            {t.isOverdue && <span className="block text-rose-600 font-semibold">{t.overdueDays}d overdue</span>}
                            {t.isDueSoon && <span className="block text-amber-600 font-semibold">Due in {t.daysUntilDue}d</span>}
                          </td>
                          <td className="px-4 py-2.5"><StatusIndicator status={t.status === 'Returned' ? 'Completed' : t.status === 'Overdue' || t.status === 'Lost' || t.status === 'Damaged' ? 'Rejected' : 'Active'} /></td>
                          <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                            {isActive ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenewTarget(t);
                                    setRenewDueDate(addDaysToDateStr(t.dueDate > liveTodayIst ? t.dueDate : liveTodayIst, 7));
                                  }}
                                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer inline-flex items-center gap-1"
                                >
                                  <RefreshCw className="w-3 h-3" /> Renew
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReturnTarget(t);
                                    setReturnDateInput(getNowKolkata().date);
                                    setReturnCondition('Good');
                                    setReturnNotes('');
                                  }}
                                  className="px-2.5 py-1 rounded bg-emerald-600 text-white cursor-pointer"
                                >
                                  Return / Condition
                                </button>
                              </>
                            ) : (
                              <span className="text-slate-500 font-mono">{t.returnDate}{t.returnCondition && t.returnCondition !== 'Good' ? ` (${t.returnCondition})` : ''}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">Manage Catalogue & Physical Copies ({books.length})</h3>
            </div>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 sticky top-0 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2">Title / Author</th>
                    <th className="px-4 py-2">Category / Lang</th>
                    <th className="px-4 py-2">Copies (Avail / Total)</th>
                    <th className="px-4 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {books.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-2">
                        <p className="font-medium">{b.title}</p>
                        <p className="text-slate-500">{b.author}</p>
                      </td>
                      <td className="px-4 py-2">{b.category} · {b.language}</td>
                      <td className="px-4 py-2 font-mono tabular-nums">
                        {b.availableCopies} / {b.totalCopies}
                        {b.issuedCopies > 0 && <span className="text-sky-600 ml-1">({b.issuedCopies} issued)</span>}
                        {b.lostDamagedCopies > 0 && <span className="text-amber-600 ml-1">({b.lostDamagedCopies} lost/dmg)</span>}
                      </td>
                      <td className="px-4 py-2 text-right space-x-2 whitespace-nowrap">
                        <button type="button" onClick={() => openCopyManager(b)} className="text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">Copies</button>
                        <button type="button" onClick={() => startEditBook(b)} className="text-sky-700 dark:text-sky-400 hover:underline cursor-pointer">Edit</button>
                        {confirmDeleteBookId === b.id ? (
                          <span className="inline-flex items-center gap-1.5">
                            <button type="button" onClick={() => handleDeleteBook(b)} className="text-rose-700 dark:text-rose-400 font-semibold hover:underline cursor-pointer">Confirm</button>
                            <button type="button" onClick={() => setConfirmDeleteBookId(null)} className="text-slate-500 hover:underline cursor-pointer">Cancel</button>
                          </span>
                        ) : (
                          <button type="button" onClick={() => setConfirmDeleteBookId(b.id)} className="text-rose-600 hover:underline cursor-pointer">Delete</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {allRes.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-semibold">Reservation History & Status Tracking ({allRes.length})</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Student ID</th>
                      <th className="px-4 py-2.5">Book Title</th>
                      <th className="px-4 py-2.5">Requested</th>
                      <th className="px-4 py-2.5">Updated</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {allRes.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2.5 font-medium">{r.requesterName}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{r.requesterCode || r.requesterUserId}</td>
                        <td className="px-4 py-2.5">{r.bookTitle}</td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-500">{formatDateTime(r.createdAt)}</td>
                        <td className="px-4 py-2.5 tabular-nums text-slate-500">{r.updatedAt ? formatDateTime(r.updatedAt) : '—'}</td>
                        <td className="px-4 py-2.5"><StatusIndicator status={r.status} /></td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                          {r.status === 'Pending' && (
                            <>
                              <button type="button" disabled={resActionBusyId === r.id} onClick={() => handleReservationStatus(r.id, 'Approved')} className="text-emerald-600 font-medium hover:underline cursor-pointer">Approve</button>
                              <button type="button" disabled={resActionBusyId === r.id} onClick={() => handleReservationStatus(r.id, 'Rejected')} className="text-rose-600 font-medium hover:underline cursor-pointer">Reject</button>
                            </>
                          )}
                          {r.status === 'Approved' && (
                            <>
                              <button type="button" onClick={() => prefillIssueFromReservation(r)} className="text-teal-700 dark:text-teal-400 font-medium hover:underline cursor-pointer">Issue copy</button>
                              <button type="button" disabled={resActionBusyId === r.id} onClick={() => handleReservationStatus(r.id, 'Cancelled')} className="text-slate-500 hover:underline cursor-pointer">Cancel</button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : tab === 'reports' && canViewReports && reportSummary ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: 'Total Titles', value: reportSummary.totalTitles },
              { label: 'Physical Copies', value: reportSummary.totalCopies },
              { label: 'Available Copies', value: reportSummary.availableCopies },
              { label: 'Currently Issued', value: reportSummary.issuedCopies },
              { label: 'Lost / Damaged', value: reportSummary.lostDamagedCopies },
              { label: 'Overdue Loans', value: reportSummary.overdueCount },
              { label: 'Due Within 3 Days', value: reportSummary.dueSoonCount },
              { label: 'Pending Reservations', value: reportSummary.pendingReservations },
            ].map((card) => (
              <div key={card.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <p className="text-xs text-slate-500">{card.label}</p>
                <p className="text-2xl font-bold text-slate-900 dark:text-white mt-1 tabular-nums">{card.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Holdings by Language</div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70">
                  <tr>
                    <th className="px-4 py-2">Language</th>
                    <th className="px-4 py-2">Titles</th>
                    <th className="px-4 py-2">Available / Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {reportSummary.byLanguage.map((row) => (
                    <tr key={row.language}>
                      <td className="px-4 py-2 font-medium">{row.language}</td>
                      <td className="px-4 py-2 tabular-nums">{row.titles}</td>
                      <td className="px-4 py-2 font-mono tabular-nums">{row.availableCopies} / {row.totalCopies}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">Holdings by Category</div>
              <div className="max-h-72 overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 sticky top-0">
                    <tr>
                      <th className="px-4 py-2">Category</th>
                      <th className="px-4 py-2">Titles</th>
                      <th className="px-4 py-2">Avail / Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {reportSummary.byCategory.map((row) => (
                      <tr key={row.category}>
                        <td className="px-4 py-2 font-medium">{row.category}</td>
                        <td className="px-4 py-2 tabular-nums">{row.titles}</td>
                        <td className="px-4 py-2 font-mono tabular-nums">{row.availableCopies} / {row.totalCopies}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-sm font-semibold">
              Circulation Register — Read-Only ({allTx.length})
            </div>
            {allTx.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No circulation records found.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-4 py-2">Borrower</th>
                      <th className="px-4 py-2">Book & Barcode</th>
                      <th className="px-4 py-2">Issued → Due</th>
                      <th className="px-4 py-2">Returned</th>
                      <th className="px-4 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {allTx.map((t) => (
                      <tr key={t.id}>
                        <td className="px-4 py-2">{t.borrowerName}</td>
                        <td className="px-4 py-2">{t.bookTitle}{t.copyCode ? ` (${t.copyCode})` : ''}</td>
                        <td className="px-4 py-2 font-mono tabular-nums">{t.issueDate} → {t.dueDate}</td>
                        <td className="px-4 py-2 font-mono tabular-nums">{t.returnDate ?? '—'}</td>
                        <td className="px-4 py-2"><StatusIndicator status={t.status === 'Returned' ? 'Completed' : t.status === 'Overdue' || t.status === 'Lost' || t.status === 'Damaged' ? 'Rejected' : 'Active'} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {copyModalBook && canManageLibrary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Physical Copies — {copyModalBook.title}</h3>
                <p className="text-[11px] text-slate-500">Each copy has a unique barcode. Available count updates automatically.</p>
              </div>
              <button type="button" onClick={() => setCopyModalBook(null)} className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <form onSubmit={handleAddCopy} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input type="text" value={newCopyCode} onChange={(e) => setNewCopyCode(e.target.value)} placeholder="Unique Barcode *" required className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono" />
                <input type="text" value={newCopyShelf} onChange={(e) => setNewCopyShelf(e.target.value)} placeholder="Shelf Location" className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <button type="submit" className="px-3 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white cursor-pointer">Add Copy</button>
              </form>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-3 py-2">Barcode</th>
                      <th className="px-3 py-2">Shelf</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {copyList.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-mono">{c.copyCode}</td>
                        <td className="px-3 py-2 text-slate-500">{c.shelfLocation ?? '—'}</td>
                        <td className="px-3 py-2 font-semibold">{c.status}</td>
                        <td className="px-3 py-2 text-right space-x-2">
                          {c.status !== 'Issued' && (
                            <>
                              {c.status !== 'Available' && <button type="button" onClick={() => handleUpdateCopyStatus(c, 'Available')} className="text-emerald-600 hover:underline cursor-pointer">Restore</button>}
                              {c.status !== 'Damaged' && <button type="button" onClick={() => handleUpdateCopyStatus(c, 'Damaged')} className="text-amber-600 hover:underline cursor-pointer">Damaged</button>}
                              {c.status !== 'Lost' && <button type="button" onClick={() => handleUpdateCopyStatus(c, 'Lost')} className="text-rose-600 hover:underline cursor-pointer">Lost</button>}
                              <button type="button" onClick={() => handleDeleteCopy(c)} className="text-slate-400 hover:text-rose-600 cursor-pointer" title="Delete unused copy"><Trash2 className="w-3.5 h-3.5 inline" /></button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {returnTarget && canManageLibrary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleConfirmReturn} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-sm font-semibold">Record Return / Condition — {returnTarget.bookTitle}</h3>
            <p className="text-xs text-slate-500">Borrower: {returnTarget.borrowerName} · Copy: <span className="font-mono">{returnTarget.copyCode ?? '—'}</span> · Issued: {returnTarget.issueDate}</p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">Return Date (IST) *</label>
                <input type="date" min={returnTarget.issueDate} value={returnDateInput} onChange={(e) => setReturnDateInput(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">Copy Condition *</label>
                <select value={returnCondition} onChange={(e) => setReturnCondition(e.target.value as 'Good' | 'Damaged' | 'Lost')} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  <option value="Good">Good (Returned to Available shelf)</option>
                  <option value="Damaged">Damaged (Exclude from Available)</option>
                  <option value="Lost">Lost (Exclude from Available)</option>
                </select>
              </div>
              <textarea rows={2} value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} placeholder="Condition notes (optional)" className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white cursor-pointer">Confirm</button>
            </div>
          </form>
        </div>
      )}

      {renewTarget && canManageLibrary && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleConfirmRenew} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-sm w-full p-5 space-y-4">
            <h3 className="text-sm font-semibold">Renew Book — {renewTarget.bookTitle}</h3>
            <p className="text-xs text-slate-500">Current due date: <span className="font-mono">{renewTarget.dueDate}</span></p>
            <div>
              <label className="block text-xs text-slate-500 mb-1">New Due Date (IST) *</label>
              <input type="date" min={addDaysToDateStr(renewTarget.dueDate > liveTodayIst ? renewTarget.dueDate : liveTodayIst, 1)} value={renewDueDate} onChange={(e) => setRenewDueDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRenewTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 cursor-pointer">Cancel</button>
              <button type="submit" className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-teal-600 text-white cursor-pointer">Renew Loan</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ==========================================
// 2. HOSTEL MANAGEMENT VIEW
// ==========================================

export function HostelView({ user }: { user: AuthUser }) {
  const [tab, setTab] = useState<'records' | 'entry-exit' | 'rooms'>('records');
  const [isManager, setIsManager] = useState(false);
  const [students, setStudents] = useState<HostelStudentRecord[]>([]);
  const [rooms, setRooms] = useState<HostelRoomItem[]>([]);
  const [entryExits, setEntryExits] = useState<HostelEntryExitItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Entry/Exit Form — dynamic upcoming Asia/Kolkata slot (never hardcoded)
  const nowIst = useKolkataNow();
  const hostelTodayIst = nowIst.date;
  const initialHostelSlot = getSuggestedNextKolkataSlot(30, 120);
  const [eeStudentUserId, setEeStudentUserId] = useState(user.id);
  const [leavingDate, setLeavingDate] = useState(initialHostelSlot.startDate);
  const [leavingTime, setLeavingTime] = useState(initialHostelSlot.startTime);
  const [expectedReturnDate, setExpectedReturnDate] = useState(initialHostelSlot.endDate);
  const [expectedReturnTime, setExpectedReturnTime] = useState(initialHostelSlot.endTime);
  const [purpose, setPurpose] = useState('');
  const [goingWithFamily, setGoingWithFamily] = useState(false);

  // Warden Room / Allocation Forms
  const [roomNumber, setRoomNumber] = useState('');
  const [blockOrWing, setBlockOrWing] = useState('');
  const [roomCapacity, setRoomCapacity] = useState('');
  const [allocRosterId, setAllocRosterId] = useState('');
  const [allocRoomId, setAllocRoomId] = useState('');

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        isManager: boolean;
        students: HostelStudentRecord[];
        rooms: HostelRoomItem[];
        entryExits: HostelEntryExitItem[];
      }>('/api/hostel/overview');
      setIsManager(res.isManager);
      setStudents(res.students);
      setRooms(res.rooms);
      setEntryExits(res.entryExits);
      if (res.isManager && res.students.find((s) => s.userId)) {
        const firstLinked = res.students.find((s) => s.userId)!;
        if (eeStudentUserId === user.id && firstLinked.userId) setEeStudentUserId(firstLinked.userId);
      }
      if (res.students[0] && !allocRosterId) setAllocRosterId(res.students[0].rosterId);
      if (res.rooms[0] && !allocRoomId) setAllocRoomId(res.rooms[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Hostel Management.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  async function handleAddEntryExit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const hostelErr = validateHostelSchedule({
      leavingDate,
      leavingTime,
      expectedReturnDate,
      expectedReturnTime,
      requireFuture: true,
    });
    if (hostelErr) {
      setError(hostelErr);
      return;
    }
    try {
      await apiFetch('/api/hostel/entry-exit', {
        method: 'POST',
        body: JSON.stringify({
          studentUserId: isManager ? eeStudentUserId : user.id,
          leavingDate,
          leavingTime,
          purpose,
          goingWithFamily,
          expectedReturnDate,
          expectedReturnTime,
        }),
      });
      setSuccess('Hostel entry/exit record saved.');
      setPurpose('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to log entry/exit.');
    }
  }

  async function handleRecordActualReturn(id: string) {
    const nowIst = getNowKolkata();
    const record = entryExits.find((e) => e.id === id);
    const actualReturnDate = window.prompt('Actual Return Date (YYYY-MM-DD, IST):', nowIst.date);
    if (!actualReturnDate) return;
    const actualReturnTime = window.prompt('Actual Return Time (HH:MM, IST):', nowIst.time);
    if (!actualReturnTime) return;
    if (record) {
      const err = validateActualHostelReturn({
        leavingDate: record.leavingDate,
        leavingTime: record.leavingTime,
        actualReturnDate,
        actualReturnTime,
      });
      if (err) {
        setError(err);
        return;
      }
    }
    try {
      await apiFetch(`/api/hostel/entry-exit/${id}/return`, {
        method: 'PATCH',
        body: JSON.stringify({ actualReturnDate, actualReturnTime }),
      });
      setSuccess('Actual hostel return recorded.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record return.');
    }
  }

  async function handleAddRoom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/hostel/rooms', {
        method: 'POST',
        body: JSON.stringify({
          roomNumber,
          blockOrWing: blockOrWing || null,
          capacity: roomCapacity ? Number(roomCapacity) : null,
        }),
      });
      setSuccess(`Added hostel room ${roomNumber}.`);
      setRoomNumber('');
      setBlockOrWing('');
      setRoomCapacity('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add room.');
    }
  }

  async function handleAllocateRoom(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch('/api/hostel/allocations', {
        method: 'POST',
        body: JSON.stringify({ rosterId: allocRosterId, roomId: allocRoomId }),
      });
      setSuccess('Hostel room allocation updated.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Room allocation failed.');
    }
  }

  async function toggleRoomAvail(rm: HostelRoomItem) {
    try {
      await apiFetch(`/api/hostel/rooms/${rm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: !rm.isAvailable }),
      });
      setSuccess(`Room ${rm.roomNumber} availability updated.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update room.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Hostel Management</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Hostel resident records, multi-day student entry/exit logs, and Warden room allocation oversight
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
        <button type="button" onClick={() => setTab('records')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'records' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          Hostel Student Records ({students.length})
        </button>
        <button type="button" onClick={() => setTab('entry-exit')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'entry-exit' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
          Entry & Exit ({entryExits.length})
        </button>
        {isManager && (
          <button type="button" onClick={() => setTab('rooms')} className={`px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'rooms' ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}>
            Rooms & Allocations ({rooms.length})
          </button>
        )}
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <LoadingState />
      ) : tab === 'records' ? (
        students.length === 0 ? (
          <EmptyState title="No hostel residents found" description="Registered hostel resident accounts will appear here." />
        ) : (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="px-4 py-3">Roll Number / ID</th>
                    <th className="px-4 py-3">Department & Year</th>
                    <th className="px-4 py-3">Class / Section</th>
                    <th className="px-4 py-3">Hostel Room Number</th>
                    <th className="px-4 py-3">Resident Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {students.map((s) => (
                    <tr key={s.rosterId}>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{s.fullName}</td>
                      <td className="px-4 py-3 font-mono text-xs">{s.rollNumber ?? 'Not stored'}</td>
                      <td className="px-4 py-3 text-xs">{s.department ?? '—'} · {s.academicYear ?? '—'}</td>
                      <td className="px-4 py-3 text-xs">{s.classSection ?? '—'}</td>
                      <td className="px-4 py-3 font-mono text-xs">{s.roomNumber ?? 'Not allocated'}</td>
                      <td className="px-4 py-3"><StatusIndicator status="Active" /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : tab === 'entry-exit' ? (
        <div className="space-y-6">
          <form onSubmit={handleAddEntryExit} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold flex items-center gap-2"><DoorOpen className="w-4 h-4 text-teal-600" /> Log Hostel Entry / Exit (Multi-day Outing Supported)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {isManager && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Hostel Student *</label>
                  <select value={eeStudentUserId} onChange={(e) => setEeStudentUserId(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                    {students.filter((s) => s.userId).map((s) => (
                      <option key={s.rosterId} value={s.userId!}>{s.fullName} ({s.rollNumber ?? 'ID'})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Date of Leaving *</label>
                <input type="date" min={hostelTodayIst} value={leavingDate} onChange={(e) => setLeavingDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Time of Leaving * <span className="font-normal text-slate-400">(IST now: {nowIst.time})</span>
                </label>
                <input
                  type="time"
                  min={leavingDate === nowIst.date ? nowIst.time : undefined}
                  value={leavingTime}
                  onChange={(e) => setLeavingTime(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expected Return Date *</label>
                <input type="date" min={leavingDate || hostelTodayIst} value={expectedReturnDate} onChange={(e) => setExpectedReturnDate(e.target.value)} required className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Expected Return Time *</label>
                <input
                  type="time"
                  min={expectedReturnDate === leavingDate ? leavingTime || undefined : undefined}
                  value={expectedReturnTime}
                  onChange={(e) => setExpectedReturnTime(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={goingWithFamily} onChange={(e) => setGoingWithFamily(e.target.checked)} className="rounded" />
                  <span>Going with family</span>
                </label>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Purpose / Reason *</label>
              <input type="text" value={purpose} onChange={(e) => setPurpose(e.target.value)} required placeholder="Reason for leaving hostel" className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
            </div>
            <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 cursor-pointer">
              Save Entry / Exit Record
            </button>
          </form>

          {entryExits.length === 0 ? (
            <EmptyState title="No hostel entry/exit logs yet" description="Hostel leaving, expected return, and actual return records will appear here." />
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Purpose & Family</th>
                      <th className="px-4 py-3">Leaving</th>
                      <th className="px-4 py-3">Expected Return</th>
                      <th className="px-4 py-3">Actual Return</th>
                      <th className="px-4 py-3">Status</th>
                      {isManager && <th className="px-4 py-3 text-right">Warden</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {entryExits.map((ee) => (
                      <tr key={ee.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900 dark:text-white">{ee.studentName}</p>
                          <p className="font-mono text-slate-500">{ee.rollNumber ?? '—'}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p>{ee.purpose}</p>
                          <p className="text-slate-500">{ee.goingWithFamily ? 'With family' : 'Independent'}</p>
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">{ee.leavingDate} · {ee.leavingTime}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{ee.expectedReturnDate} · {ee.expectedReturnTime}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {ee.actualReturnDate ? `${ee.actualReturnDate} · ${ee.actualReturnTime}` : <span className="text-slate-400">Not returned</span>}
                        </td>
                        <td className="px-4 py-3"><StatusIndicator status={ee.status === 'Returned' ? 'Completed' : ee.status === 'Out' ? 'Ongoing' : 'Pending'} /></td>
                        {isManager && (
                          <td className="px-4 py-3 text-right">
                            {ee.status !== 'Returned' && (
                              <button type="button" onClick={() => handleRecordActualReturn(ee.id)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-teal-600 text-white cursor-pointer">
                                <LogIn className="w-3 h-3" /> Record Return
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form onSubmit={handleAddRoom} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h2 className="text-base font-semibold flex items-center gap-2"><BedDouble className="w-4 h-4 text-teal-600" /> Add Hostel Room</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input type="text" value={roomNumber} onChange={(e) => setRoomNumber(e.target.value)} placeholder="Room Number *" required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="text" value={blockOrWing} onChange={(e) => setBlockOrWing(e.target.value)} placeholder="Wing / Floor (Optional)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
                <input type="number" min={1} value={roomCapacity} onChange={(e) => setRoomCapacity(e.target.value)} placeholder="Capacity (Optional)" className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950" />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0B1F3F] text-white dark:bg-teal-600 cursor-pointer">Add Room</button>
            </form>

            <form onSubmit={handleAllocateRoom} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h2 className="text-base font-semibold">Allocate / Change Student Room</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select value={allocRosterId} onChange={(e) => setAllocRosterId(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {students.map((s) => (
                    <option key={s.rosterId} value={s.rosterId}>{s.fullName} ({s.roomNumber ?? 'Unassigned'})</option>
                  ))}
                </select>
                <select value={allocRoomId} onChange={(e) => setAllocRoomId(e.target.value)} required className="px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950">
                  {rooms.length === 0 ? <option value="">Add a room first</option> : rooms.map((rm) => (
                    <option key={rm.id} value={rm.id}>Room {rm.roomNumber} ({rm.occupiedCount}{rm.capacity ? `/${rm.capacity}` : ''} occ.)</option>
                  ))}
                </select>
              </div>
              <button type="submit" disabled={!allocRoomId} className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50 cursor-pointer">
                Save Room Allocation
              </button>
            </form>
          </div>

          {rooms.length === 0 ? (
            <EmptyState title="No hostel rooms configured" description="Add real hostel rooms above to manage occupancy, availability, and student room allocations." />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {rooms.map((rm) => (
                <div key={rm.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-slate-900 dark:text-white">Room {rm.roomNumber}</h3>
                    <StatusIndicator status={rm.isAvailable ? 'Available' : 'Unavailable'} />
                  </div>
                  <p className="text-xs text-slate-500">
                    Wing: {rm.blockOrWing ?? 'Not assigned'} · Occupancy: {rm.occupiedCount}{rm.capacity !== null ? ` / ${rm.capacity}` : ' (capacity not set)'}
                  </p>
                  <button type="button" onClick={() => toggleRoomAvail(rm)} className="text-xs text-teal-700 dark:text-teal-400 hover:underline cursor-pointer">
                    Mark {rm.isAvailable ? 'Unavailable' : 'Available'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
