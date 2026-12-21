import { normalizeServiceSelection, toggleServiceSelection, type ServiceRule } from './lib/serviceRules';
import { lazy, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { format, addDays, parseISO, isValid } from 'date-fns';
import { FetchErrorView } from './components/FetchErrorView';
import { useCalculateForRoom, useComparisons, useMultiRoomCalculator } from './components/useHotelCalculator';
import { Branch, RoomType, DateAdjustment, GlobalAdjustment, StayDiscount, EarlyCheckinLateCheckoutType, Item, SelectedRoomItem } from './components/types';
import { BookOpen, Calculator, ClipboardCheck, Hotel, Image as ImageIcon, Layers, MessageSquareText, PackageCheck } from 'lucide-react';
import { FeatureBoundary, FeatureLoading } from './components/FeatureBoundary';
import { loadHotelData } from './lib/hotelData';
import { RoomView } from './features/room/RoomView';
import { MultiRoomView, preloadMultiRoomView } from './features/room/MultiRoomView';
import { ItemsView, preloadItemsView } from './features/items/ItemsView';
import { createSessionWriter, readSessionScroll, readSessionState, writeSessionScroll } from './lib/session';

const loadFlyer = () => import('./features/flyer/App');
const FlyerStudio = lazy(loadFlyer);
const loadWiki = () => import('./features/wiki/WikiApp');
const WikiStudio = lazy(loadWiki);
const loadQuiz = () => import('./features/quiz/QuizApp');
const QuizStudio = lazy(loadQuiz);
const loadCskh = () => import('./features/cskh/CskhApp');
const CskhStudio = lazy(loadCskh);

const currencyFormatter = new Intl.NumberFormat('vi-VN');
const formatCurrency = (amount: number) => `${currencyFormatter.format(amount)} VND`;
interface PersistedSession {
  version: 1;
  activeTab: 'room' | 'items' | 'flyer' | 'wiki' | 'quiz' | 'cskh';
  roomMode: 'single' | 'multi';
  selectedBranchId: string;
  selectedRoomId: string;
  paidAmount?: number;
  checkIn: string;
  checkOut: string;
  globalAdjustment: GlobalAdjustment;
  includeVAT: boolean;
  vatRate: number;
  compareBranchIds: string[];
  compareRoomIds: string[];
  selectedEarlyLateOptions: EarlyCheckinLateCheckoutType[];
  multiRooms: Array<Omit<SelectedRoomItem, 'earlyLateOptions'> & { earlyLateOptions: EarlyCheckinLateCheckoutType[] }>;
  selectedQuantities: Record<string, number>;
  /** Legacy field kept so sessions written before the scroll split still restore. */
  scrollY?: number;
}

function isValidStayDates(checkIn: unknown, checkOut: unknown): checkIn is string {
  if (typeof checkIn !== 'string' || typeof checkOut !== 'string') return false;
  const start = parseISO(checkIn);
  const end = parseISO(checkOut);
  return /^\d{4}-\d{2}-\d{2}$/.test(checkIn)
    && /^\d{4}-\d{2}-\d{2}$/.test(checkOut)
    && isValid(start)
    && isValid(end)
    && checkOut > checkIn;
}

function restoreMultiRooms(
  savedRooms: PersistedSession['multiRooms'] | undefined,
  branches: Branch[],
  roomTypes: RoomType[],
  serviceRules: ServiceRule[],
  defaultCheckIn: string,
  defaultCheckOut: string,
): SelectedRoomItem[] {
  const source = Array.isArray(savedRooms) ? savedRooms.slice(0, 10) : [];
  const restored = source.flatMap((room, index) => {
    const branchId = branches.some(branch => branch.id === room?.branchId)
      ? room.branchId
      : branches[0]?.id;
    if (!branchId) return [];
    const branchRooms = roomTypes.filter(type => type.branchId === branchId);
    const roomId = branchRooms.some(type => type.id === room?.roomId)
      ? room.roomId
      : branchRooms[0]?.id;
    if (!roomId) return [];
    const checkIn = isValidStayDates(room?.checkIn, room?.checkOut) ? room.checkIn : defaultCheckIn;
    const checkOut = isValidStayDates(room?.checkIn, room?.checkOut) ? room.checkOut : defaultCheckOut;
    const options = normalizeServiceSelection(Array.isArray(room?.earlyLateOptions) ? room.earlyLateOptions : [], serviceRules, checkIn, checkOut);
    return [{
      id: typeof room?.id === 'string' && room.id ? room.id : `room-${index + 1}`,
      branchId,
      roomId,
      checkIn,
      checkOut,
      earlyLateOptions: options,
      ...(typeof room?.isIncluded === 'boolean' ? { isIncluded: room.isIncluded } : {}),
    }];
  });
  if (restored.length) return restored;
  const branchId = branches[0]?.id;
  const roomId = roomTypes.find(room => room.branchId === branchId)?.id;
  return branchId && roomId ? [{
    id: 'room-1', branchId, roomId, checkIn: defaultCheckIn, checkOut: defaultCheckOut, earlyLateOptions: new Set(),
  }] : [];
}

export default function App() {
  const [savedSession] = useState<PersistedSession | null>(() => {
    const value = readSessionState<PersistedSession>();
    return value?.version === 1 ? value : null;
  });
  const [sessionWriter] = useState(() => createSessionWriter<PersistedSession>(500));
  const restoreScrollY = useRef<number | null>(readSessionScroll() ?? savedSession?.scrollY ?? 0);
  const [roomReady, setRoomReady] = useState(false);
  const [itemsReady, setItemsReady] = useState(false);
  const requests = useRef<Partial<Record<'room' | 'items' | 'flyer' | 'wiki' | 'quiz' | 'cskh', Promise<void>>>>({});
  const [activeTab, setActiveTab] = useState<'room' | 'items' | 'flyer' | 'wiki' | 'quiz' | 'cskh'>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'wiki') {
      return 'wiki';
    }
    if (savedSession?.activeTab === 'cskh') return 'cskh';
    if (savedSession?.activeTab === 'quiz') return 'quiz';
    if (savedSession?.activeTab === 'wiki') return 'wiki';
    if (savedSession?.activeTab === 'flyer') return 'flyer';
    if (savedSession?.activeTab === 'items') return 'items';
    return 'room';
  });
  const [flyerVisited, setFlyerVisited] = useState(savedSession?.activeTab === 'flyer');
  const [wikiVisited, setWikiVisited] = useState(() => (
    (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'wiki') ||
    savedSession?.activeTab === 'wiki'
  ));
  const [quizVisited, setQuizVisited] = useState(savedSession?.activeTab === 'quiz');
  const [cskhVisited, setCskhVisited] = useState(savedSession?.activeTab === 'cskh');
  const [requestedWikiDoc, setRequestedWikiDoc] = useState<{ slug: string; seq: number } | null>(null);
  const [roomMode, setRoomMode] = useState<'single' | 'multi'>(() => savedSession?.roomMode === 'multi' ? 'multi' : 'single');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [serviceRules, setServiceRules] = useState<ServiceRule[]>([]);
  const [stayDiscounts, setStayDiscounts] = useState<StayDiscount[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [comparisonRoomId, setComparisonRoomId] = useState<string | null>(null);
  const [paidAmount, setPaidAmount] = useState(() => Number.isSafeInteger(savedSession?.paidAmount) && (savedSession?.paidAmount ?? -1) >= 0 ? savedSession!.paidAmount! : 0);

  const [checkIn, setCheckIn] = useState<string>(() => format(new Date(), 'yyyy-MM-dd'));
  const [checkOut, setCheckOut] = useState<string>(() => format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [showDatePicker, setShowDatePicker] = useState<'checkIn' | 'checkOut' | null>(null);

  const [dateAdjustments, setDateAdjustments] = useState<DateAdjustment[]>([]);
  const [globalAdjustment, setGlobalAdjustment] = useState<GlobalAdjustment>({
    type: 'surcharge',
    amount: 0,
    isPercentage: true
  });
  const [includeVAT, setIncludeVAT] = useState(false);
  const [vatRate, setVatRate] = useState(10);

  const [showRoomDropdown, setShowRoomDropdown] = useState(false);
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [showNightlyDetails, setShowNightlyDetails] = useState(false);
  const [showGlobalAdjTypeDropdown, setShowGlobalAdjTypeDropdown] = useState(false);
  const [roomLoading, setRoomLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(true);

  const [compareBranchIds, setCompareBranchIds] = useState<string[]>([]);
  const [compareRoomIds, setCompareRoomIds] = useState<string[]>([]);
  const [showCompareFilter, setShowCompareFilter] = useState(false);
  const [filterTab, setFilterTab] = useState<'branch' | 'room'>('branch');

  const [roomError, setRoomError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const loading = activeTab === 'room' ? roomLoading : itemsLoading;
  const fetchError = activeTab === 'room' ? roomError : itemsError;

  const [selectedEarlyLateOptions, setSelectedEarlyLateOptions] = useState<Set<EarlyCheckinLateCheckoutType>>(new Set());

  // Multi-room state
  const [multiRooms, setMultiRooms] = useState<SelectedRoomItem[]>([]);

  const [items, setItems] = useState<Item[]>([]);
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});

  useEffect(() => {
    const snapshot: PersistedSession = {
      version: 1,
      activeTab,
      roomMode,
      selectedBranchId,
      selectedRoomId,
      paidAmount,
      checkIn,
      checkOut,
      globalAdjustment,
      includeVAT,
      vatRate,
      compareBranchIds,
      compareRoomIds,
      selectedEarlyLateOptions: [...selectedEarlyLateOptions],
      multiRooms: multiRooms.map(room => ({ ...room, earlyLateOptions: [...room.earlyLateOptions] })),
      selectedQuantities: itemsReady ? selectedQuantities : savedSession?.selectedQuantities ?? {},
      ...(!roomReady && savedSession ? {
        selectedBranchId: savedSession.selectedBranchId, selectedRoomId: savedSession.selectedRoomId,
        checkIn: savedSession.checkIn, checkOut: savedSession.checkOut,
        globalAdjustment: savedSession.globalAdjustment, includeVAT: savedSession.includeVAT,
        vatRate: savedSession.vatRate, compareBranchIds: savedSession.compareBranchIds,
        compareRoomIds: savedSession.compareRoomIds, selectedEarlyLateOptions: savedSession.selectedEarlyLateOptions,
        multiRooms: savedSession.multiRooms,
      } : {}),
    };
    sessionWriter.schedule(snapshot);
  }, [
    roomReady, itemsReady, savedSession, activeTab, roomMode, selectedBranchId, selectedRoomId, checkIn, checkOut,
    globalAdjustment, includeVAT, vatRate, compareBranchIds, compareRoomIds, paidAmount,
    selectedEarlyLateOptions, multiRooms, selectedQuantities, sessionWriter,
  ]);

  useEffect(() => {
    const previousRestoration = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    let frame = 0;
    let lastScrollY = window.scrollY;
    const saveScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const current = window.scrollY;
        if (current === lastScrollY) return;
        lastScrollY = current;
        writeSessionScroll(current);
      });
    };
    const saveScrollImmediately = () => {
      lastScrollY = window.scrollY;
      writeSessionScroll(lastScrollY);
    };
    window.addEventListener('scroll', saveScroll, { passive: true });
    window.addEventListener('pagehide', saveScrollImmediately);
    return () => {
      window.history.scrollRestoration = previousRestoration;
      window.removeEventListener('scroll', saveScroll);
      window.removeEventListener('pagehide', saveScrollImmediately);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    // A debounced snapshot can still be pending when the tab is closed.
    const flushSession = () => sessionWriter.flush();
    window.addEventListener('pagehide', flushSession);
    return () => window.removeEventListener('pagehide', flushSession);
  }, [sessionWriter]);

  const restoreScroll = useCallback(() => {
    const target = restoreScrollY.current;
    if (target === null) return;
    restoreScrollY.current = null;
    window.scrollTo(0, target);
  }, []);

  const onChangeQuantity = useCallback((id: string, quantity: number) => {
    setSelectedQuantities(prev => {
      if (quantity <= 0) {
        const next = { ...prev };
        delete next[id];
        return next;
      }
      return { ...prev, [id]: quantity };
    });
  }, []);

  const toggleEarlyLateOption = useCallback((code: string) => {
    setSelectedEarlyLateOptions(prev => toggleServiceSelection(prev, code, serviceRules, checkIn, checkOut));
  }, [serviceRules, checkIn, checkOut]);

  useEffect(() => {
    if (!roomReady) return;
    setSelectedEarlyLateOptions(prev => {
      const next = normalizeServiceSelection(prev, serviceRules, checkIn, checkOut);
      return [...prev].join('|') === [...next].join('|') ? prev : next;
    });
    setMultiRooms(prev => {
      let changed = false;
      const next = prev.map(room => {
        const selected = normalizeServiceSelection(room.earlyLateOptions, serviceRules, room.checkIn, room.checkOut);
        if ([...selected].join('|') === [...room.earlyLateOptions].join('|')) return room;
        changed = true;
        return { ...room, earlyLateOptions: selected };
      });
      return changed ? next : prev;
    });
  }, [serviceRules, checkIn, checkOut, roomReady]);

  const fetchData = useCallback((scope: 'room' | 'items', forceRefresh = false): Promise<void> => {
    const pending = requests.current[scope];
    if (pending && !forceRefresh) return pending;
    const setGroupLoading = scope === 'room' ? setRoomLoading : setItemsLoading;
    const setGroupError = scope === 'room' ? setRoomError : setItemsError;
    setGroupLoading(true);
    setGroupError(null);
    const request = (async () => {
      try {
        const hotelData = await loadHotelData(scope, { forceRefresh });
        if (scope === 'room') {
          const { branches: bData, roomTypes: rData, stayDiscounts: dData, dateAdjustments: aData, serviceRules: services } = hotelData as {
            branches: Branch[]; roomTypes: RoomType[]; stayDiscounts: StayDiscount[]; dateAdjustments: DateAdjustment[]; serviceRules: ServiceRule[];
          };
          setBranches(bData);
          setRoomTypes(rData);
          setStayDiscounts(dData);
          setServiceRules(services);
          setDateAdjustments(aData);
          if (bData.length > 0) {
            const restore = savedSession;
            const defaultBranchId = bData[0].id;
            const selectedBranch = restore && bData.some(branch => branch.id === restore.selectedBranchId)
              ? restore.selectedBranchId
              : defaultBranchId;
            const defaultBranchRooms = rData.filter(room => room.branchId === selectedBranch);
            const selectedRoom = restore && defaultBranchRooms.some(room => room.id === restore.selectedRoomId)
              ? restore.selectedRoomId
              : defaultBranchRooms[0]?.id || '';
            const defaultCheckIn = format(new Date(), 'yyyy-MM-dd');
            const defaultCheckOut = format(addDays(new Date(), 1), 'yyyy-MM-dd');
            const validSavedStay = isValidStayDates(restore?.checkIn, restore?.checkOut);
            const restoredCheckIn = validSavedStay && restore ? restore.checkIn : defaultCheckIn;
            const restoredCheckOut = validSavedStay && restore ? restore.checkOut : defaultCheckOut;
            const restoredAdjustment = restore?.globalAdjustment;
            const validAdjustment = restoredAdjustment
              && (restoredAdjustment.type === 'surcharge' || restoredAdjustment.type === 'discount')
              && Number.isFinite(restoredAdjustment.amount)
              && restoredAdjustment.amount >= 0
              && typeof restoredAdjustment.isPercentage === 'boolean';

            setSelectedBranchId(selectedBranch);
            setSelectedRoomId(selectedRoom);
            setCheckIn(restoredCheckIn);
            setCheckOut(restoredCheckOut);
            const legacyGoogleReviews = (restoredAdjustment as (GlobalAdjustment & { preset?: string }) | undefined)?.preset === 'google_reviews';
            setGlobalAdjustment(legacyGoogleReviews
              ? { type: 'discount', amount: 0, isPercentage: true }
              : validAdjustment ? { ...restoredAdjustment, googleReviews: false } : { type: 'surcharge', amount: 0, isPercentage: true });
            setIncludeVAT(typeof restore?.includeVAT === 'boolean' ? restore.includeVAT : false);
            setVatRate(restore && Number.isFinite(restore.vatRate) && restore.vatRate >= 0 && restore.vatRate <= 100
              ? restore.vatRate
              : 10);
            setCompareBranchIds(Array.isArray(restore?.compareBranchIds)
              ? restore.compareBranchIds.filter(id => bData.some(branch => branch.id === id))
              : bData.map(branch => branch.id));
            setCompareRoomIds(Array.isArray(restore?.compareRoomIds)
              ? restore.compareRoomIds.filter(id => rData.some(room => room.id === id))
              : rData.map(room => room.id));
            const restoredOptions = normalizeServiceSelection(Array.isArray(restore?.selectedEarlyLateOptions) ? restore.selectedEarlyLateOptions : [], services, restoredCheckIn, restoredCheckOut);
            setSelectedEarlyLateOptions(restoredOptions);
            setMultiRooms(restoreMultiRooms(restore?.multiRooms, bData, rData, services, defaultCheckIn, defaultCheckOut));
          }
          setRoomReady(true);
        } else {
          const iDataMapped = (hotelData as { items: Item[] }).items;
          setItems(iDataMapped);
          const restore = savedSession;
          const currentItemIds = new Map(iDataMapped.map(item => [item.id, item.quantity]));
          const quantities: Record<string, number> = {};
          if (restore?.selectedQuantities && typeof restore.selectedQuantities === 'object') {
            for (const [id, quantity] of Object.entries(restore.selectedQuantities)) {
              const available = currentItemIds.get(id);
              if (available !== undefined && Number.isInteger(quantity) && quantity > 0 && available > 0) {
                quantities[id] = Math.min(quantity, available);
              }
            }
          }
          setSelectedQuantities(quantities);
          setItemsReady(true);
        }
      } catch (error) {
        setGroupError(error instanceof Error ? error.message : 'Không tải được dữ liệu từ Supabase.');
      } finally {
        setGroupLoading(false);
      }
    })();
    requests.current[scope] = request;
    void request.finally(() => {
      if (requests.current[scope] === request) delete requests.current[scope];
    });
    return request;
  }, [savedSession]);

  useEffect(() => {
    if ((activeTab === 'room' || activeTab === 'items') && (activeTab === 'room' ? !roomReady && !roomError : !itemsReady && !itemsError)) void fetchData(activeTab);
  }, [activeTab, roomReady, itemsReady, roomError, itemsError, fetchData]);

  useEffect(() => {
    // Fetch feature code alongside its data, with rendering errors handled by the boundary.
    if (activeTab === 'items') void preloadItemsView().catch(() => {});
    else if (roomMode === 'multi') void preloadMultiRoomView().catch(() => {});
  }, [activeTab, roomMode]);

  const filteredRoomTypes = useMemo(() =>
    roomTypes.filter(r => r.branchId === selectedBranchId)
    , [roomTypes, selectedBranchId]);

  useEffect(() => {
    if (filteredRoomTypes.length > 0) {
      const currentRoomExists = filteredRoomTypes.some(r => r.id === selectedRoomId);
      if (!currentRoomExists) {
        setSelectedRoomId(filteredRoomTypes[0].id);
      }
    } else if (selectedRoomId !== '') {
      setSelectedRoomId('');
    }
  }, [filteredRoomTypes, selectedRoomId]);

  const selectedRoom = useMemo(() =>
    roomTypes.find(r => r.id === selectedRoomId)
    , [roomTypes, selectedRoomId]);

  const calculationAdjustment = useMemo(() => ({ ...globalAdjustment, serviceRules }), [globalAdjustment, serviceRules]);

  // Single room calculation
  const calculation = useCalculateForRoom(selectedRoom, checkIn, checkOut, dateAdjustments, calculationAdjustment, stayDiscounts, includeVAT, vatRate, selectedEarlyLateOptions);

  const comparisons = useComparisons(roomTypes, branches, compareBranchIds, compareRoomIds, selectedRoom, calculation, checkIn, checkOut, dateAdjustments, calculationAdjustment, stayDiscounts, includeVAT, vatRate, selectedEarlyLateOptions, activeTab === 'room' && roomMode === 'single');
  const comparisonRoom = roomTypes.find(room => room.id === comparisonRoomId);
  const comparisonCalculation = useCalculateForRoom(comparisonRoom, checkIn, checkOut, dateAdjustments, calculationAdjustment, stayDiscounts, includeVAT, vatRate, selectedEarlyLateOptions);
  const comparisonDifference = comparisonRoom && comparisonRoom.id !== selectedRoomId && comparisonCalculation && calculation
    ? comparisonCalculation.finalTotal - calculation.finalTotal : 0;
  const comparisonVatDifference = comparisonRoom && comparisonRoom.id !== selectedRoomId && comparisonCalculation && calculation
    ? comparisonCalculation.vatValue - calculation.vatValue : 0;
  const comparisonName = comparisonRoom && comparisonRoom.id !== selectedRoomId ? `${comparisonRoom.name} (${branches.find(branch => branch.id === comparisonRoom.branchId)?.name || ''})` : '';
  useEffect(() => { setComparisonRoomId(null); }, [selectedBranchId, selectedRoomId]);

  // Multi-room calculation
  const multiRoomSummary = useMultiRoomCalculator(multiRooms, roomTypes, branches, dateAdjustments, calculationAdjustment, stayDiscounts, includeVAT, vatRate, activeTab === 'room' && roomMode === 'multi');

  // Multi-room handlers
  const handleAddMultiRoom = useCallback(() => {
    if (multiRooms.length >= 10) return;
    const lastRoom = multiRooms[multiRooms.length - 1];
    const defaultBranchId = lastRoom?.branchId || branches[0]?.id || '';
    const availableRooms = roomTypes.filter(r => r.branchId === defaultBranchId);
    const defaultRoomId = availableRooms[0]?.id || '';

    setMultiRooms(prev => [
      ...prev,
      {
        id: `room-${Date.now()}-${Math.random()}`,
        branchId: defaultBranchId,
        roomId: defaultRoomId,
        checkIn: lastRoom?.checkIn || format(new Date(), 'yyyy-MM-dd'),
        checkOut: lastRoom?.checkOut || format(addDays(new Date(), 1), 'yyyy-MM-dd'),
        earlyLateOptions: new Set()
      }
    ]);
  }, [multiRooms, branches, roomTypes]);

  const handleDuplicateMultiRoom = useCallback((index: number) => {
    if (multiRooms.length >= 10) return;
    const target = multiRooms[index];
    if (!target) return;

    setMultiRooms(prev => {
      const copy = [...prev];
      copy.splice(index + 1, 0, {
        ...target,
        id: `room-${Date.now()}-${Math.random()}`,
        earlyLateOptions: new Set(target.earlyLateOptions)
      });
      return copy;
    });
  }, [multiRooms]);

  const handleRemoveMultiRoom = useCallback((index: number) => {
    if (multiRooms.length <= 1) return;
    setMultiRooms(prev => prev.filter((_, i) => i !== index));
  }, [multiRooms.length]);

  const handleUpdateMultiRoom = useCallback((index: number, updates: Partial<SelectedRoomItem>) => {
    setMultiRooms(prev => {
      const copy = [...prev];
      const current = copy[index];
      if (!current) return prev;
      const updated = { ...current, ...updates };
      updated.earlyLateOptions = normalizeServiceSelection(updated.earlyLateOptions, serviceRules, updated.checkIn, updated.checkOut);
      copy[index] = updated;
      return copy;
    });
  }, [serviceRules]);

  const handleToggleMultiEarlyLate = useCallback((index: number, type: EarlyCheckinLateCheckoutType) => {
    setMultiRooms(prev => {
      const copy = [...prev];
      const target = copy[index];
      if (!target) return prev;
      const nextSet = toggleServiceSelection(target.earlyLateOptions, type, serviceRules, target.checkIn, target.checkOut);
      copy[index] = { ...target, earlyLateOptions: nextSet };
      return copy;
    });
  }, [serviceRules]);

  const handleToggleBranchDropdown = useCallback(() => setShowBranchDropdown((prev) => !prev), []);
  const handleSelectBranch = useCallback((branchId: string) => {
    setSelectedBranchId(branchId);
    const available = roomTypes.filter((room) => room.branchId === branchId);
    setSelectedRoomId(available[0]?.id || '');
  }, [roomTypes]);
  const handleToggleRoomDropdown = useCallback(() => setShowRoomDropdown((prev) => !prev), []);
  const handleToggleDatePicker = useCallback((type: 'checkIn' | 'checkOut') => {
    setShowDatePicker((current) => (current === type ? null : type));
  }, []);
  const handleChangeDate = useCallback((type: 'checkIn' | 'checkOut', date: string) => {
    if (type === 'checkIn') setCheckIn(date);
    else setCheckOut(date);
  }, []);
  const handleCloseDatePicker = useCallback(() => setShowDatePicker(null), []);
  const handleToggleGlobalAdjDropdown = useCallback(() => setShowGlobalAdjTypeDropdown((prev) => !prev), []);
  const handleCloseGlobalAdjDropdown = useCallback(() => setShowGlobalAdjTypeDropdown(false), []);
  const handleGlobalAdjTypeChange = useCallback((type: 'surcharge' | 'discount') => {
    setGlobalAdjustment((prev) => ({ ...prev, type }));
  }, []);
  const handleGlobalAdjAmountChange = useCallback((amount: number) => {
    setGlobalAdjustment((prev) => ({ ...prev, amount }));
  }, []);
  const handleToggleGlobalAdjPercentage = useCallback(() => {
    setGlobalAdjustment((prev) => ({ ...prev, isPercentage: !prev.isPercentage }));
  }, []);
  const handleToggleManualPromotion = useCallback((id: string) => {
    setGlobalAdjustment(prev => ({ ...prev, selectedPromotionIds: prev.selectedPromotionIds?.includes(id)
      ? prev.selectedPromotionIds.filter(value => value !== id)
      : [...(prev.selectedPromotionIds ?? []), id] }));
  }, []);
  const handleToggleNightlyDetails = useCallback(() => setShowNightlyDetails((prev) => !prev), []);
  const handleToggleCompareFilter = useCallback(() => setShowCompareFilter((prev) => !prev), []);
  const handleCloseCompareFilter = useCallback(() => setShowCompareFilter(false), []);
  const handleToggleBranchFilter = useCallback((id: string) => {
    setCompareBranchIds((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  }, []);
  const handleToggleRoomFilter = useCallback((id: string) => {
    setCompareRoomIds((prev) => (prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]));
  }, []);
  const handleSelectAllCompare = useCallback((tab: 'branch' | 'room') => {
    if (tab === 'branch') setCompareBranchIds(branches.map((branch) => branch.id));
    else setCompareRoomIds(roomTypes.map((room) => room.id));
  }, [branches, roomTypes]);
  const handleDeselectAllCompare = useCallback((tab: 'branch' | 'room') => {
    if (tab === 'branch') setCompareBranchIds([]);
    else setCompareRoomIds([]);
  }, []);
  const handleSelectComparisonRoom = useCallback((roomId: string) => {
    setComparisonRoomId((current) => (roomId === selectedRoomId || roomId === current ? null : roomId));
  }, [selectedRoomId]);
  const handleToggleIncludeRoom = useCallback((index: number) => {
    setMultiRooms((prev) => {
      const room = prev[index];
      if (!room) return prev;
      const copy = [...prev];
      copy[index] = { ...room, isIncluded: room.isIncluded === false ? true : false };
      return copy;
    });
  }, []);
  const handleShowRoomTab = useCallback(() => setActiveTab('room'), []);
  const handleShowItemsTab = useCallback(() => setActiveTab('items'), []);
  const handleShowFlyerTab = useCallback(() => { setFlyerVisited(true); setActiveTab('flyer'); }, []);
  const preloadFlyer = useCallback(() => { void loadFlyer().catch(() => {}); }, []);
  const handleShowWikiTab = useCallback(() => { setWikiVisited(true); setActiveTab('wiki'); }, []);
  const preloadWiki = useCallback(() => { void loadWiki().catch(() => {}); }, []);
  const handleShowQuizTab = useCallback(() => { setQuizVisited(true); setActiveTab('quiz'); }, []);
  const preloadQuiz = useCallback(() => { void loadQuiz().catch(() => {}); }, []);
  const handleShowCskhTab = useCallback(() => { setCskhVisited(true); setActiveTab('cskh'); }, []);
  const preloadCskh = useCallback(() => { void loadCskh().catch(() => {}); }, []);
  const handleOpenWikiDoc = useCallback((slug: string) => {
    setRequestedWikiDoc(prev => ({ slug, seq: (prev?.seq ?? 0) + 1 }));
    setWikiVisited(true);
    setActiveTab('wiki');
  }, []);
  const handleShowSingleRoomMode = useCallback(() => setRoomMode('single'), []);
  const handleShowMultiRoomMode = useCallback(() => setRoomMode('multi'), []);
  const handleRetryFetch = useCallback(() => { void fetchData(activeTab === 'room' ? 'room' : 'items', true); }, [fetchData, activeTab]);

  return (
    <div className="min-h-dvh pb-16 bg-slate-50 text-slate-900">
      {/* Top Application Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-6 pt-2.5 lg:pt-0 lg:h-14 flex flex-col items-stretch lg:flex-row lg:items-center justify-between gap-1 lg:gap-6">
          {/* Brand & Wordmark */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-bold text-sm sm:text-base tracking-tight text-brand-800 whitespace-nowrap">
              SIRIS RESIDENCES
            </span>
            <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200/60 uppercase whitespace-nowrap shrink-0">
              Nội bộ
            </span>
          </div>

          {/* Tab Switcher */}
          <nav aria-label="Điều hướng chính" className="flex items-center gap-1 overflow-x-auto custom-scrollbar -mb-px min-w-0">
            {[
              { id: 'room', label: 'Tính tiền phòng', Icon: Calculator, onClick: handleShowRoomTab },
              { id: 'items', label: 'Bồi thường vật dụng', Icon: PackageCheck, onClick: handleShowItemsTab },
              { id: 'flyer', label: 'Tạo ảnh', Icon: ImageIcon, onClick: handleShowFlyerTab, preload: preloadFlyer },
              { id: 'wiki', label: 'Wiki vận hành', Icon: BookOpen, onClick: handleShowWikiTab, preload: preloadWiki },
              { id: 'cskh', label: 'Tra cứu CSKH', Icon: MessageSquareText, onClick: handleShowCskhTab, preload: preloadCskh },
              { id: 'quiz', label: 'Kiểm tra', Icon: ClipboardCheck, onClick: handleShowQuizTab, preload: preloadQuiz },
            ].map(({ id, label, Icon, onClick, preload }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onPointerEnter={preload}
                  onFocus={preload}
                  onClick={onClick}
                  className={`relative inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap px-3 py-2.5 lg:py-4 text-xs sm:text-[13px] transition-colors cursor-pointer ${
                    active
                      ? 'text-brand-800 font-semibold after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand-700'
                      : 'text-slate-500 font-medium hover:text-slate-900'
                  }`}
                >
                  <Icon size={15} className={active ? 'text-brand-700' : 'text-slate-400'} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-3 sm:px-6 py-4 sm:py-6">
        {/* Subheader: Room Mode Switcher */}
        {activeTab === 'room' && (
          <div className="flex items-center justify-between gap-3 mb-4 sm:mb-5">
            <div className="flex items-center gap-1.5">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                {roomMode === 'single' ? 'Báo giá phòng đơn' : 'Báo giá nhiều phòng'}
              </h1>
            </div>

            <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
              <button
                type="button"
                onClick={handleShowSingleRoomMode}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  roomMode === 'single'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Hotel size={14} />
                <span>Phòng đơn</span>
              </button>
              <button
                type="button"
                onClick={handleShowMultiRoomMode}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  roomMode === 'multi'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Layers size={14} />
                <span>Nhiều phòng</span>
                {multiRooms.length > 1 && (
                  <span className={`w-4 h-4 rounded-full text-[10px] flex items-center justify-center font-bold ${
                    roomMode === 'multi' ? 'bg-brand-700 text-white' : 'bg-slate-900 text-white'
                  }`}>
                    {multiRooms.length}
                  </span>
                )}
              </button>
            </div>
          </div>
        )}

        {flyerVisited && <div key="flyer-studio" hidden={activeTab !== 'flyer'}><FeatureBoundary><FlyerStudio /></FeatureBoundary></div>}
        {wikiVisited && <div key="wiki-studio" hidden={activeTab !== 'wiki'}><FeatureBoundary><WikiStudio requestedDoc={requestedWikiDoc} /></FeatureBoundary></div>}
        {quizVisited && <div key="quiz-studio" hidden={activeTab !== 'quiz'}><FeatureBoundary><QuizStudio onOpenWikiDoc={handleOpenWikiDoc} /></FeatureBoundary></div>}
        {cskhVisited && <div key="cskh-studio" hidden={activeTab !== 'cskh'}><FeatureBoundary><CskhStudio /></FeatureBoundary></div>}
        {activeTab !== 'flyer' && activeTab !== 'wiki' && activeTab !== 'quiz' && activeTab !== 'cskh' && (fetchError ? (
          <FetchErrorView message={fetchError} onRetry={handleRetryFetch} />
        ) : loading ? (
          <FeatureLoading />
        ) : (
          <FeatureBoundary key={activeTab} onReady={restoreScroll}>
            {activeTab === 'room' ? (
              roomMode === 'single' ? (
                <RoomView
                  serviceRules={serviceRules}
                  promotions={stayDiscounts}
                  onToggleManualPromotion={handleToggleManualPromotion}
                  branches={branches}
                  roomTypes={roomTypes}
                  filteredRoomTypes={filteredRoomTypes}
                  dateAdjustments={dateAdjustments}
                  selectedBranchId={selectedBranchId}
                  selectedRoomId={selectedRoomId}
                  checkIn={checkIn}
                  checkOut={checkOut}
                  showDatePicker={showDatePicker}
                  calculation={calculation}
                  comparisons={comparisons}
                  comparisonRoom={comparisonRoom}
                  comparisonCalculation={comparisonCalculation}
                  comparisonDifference={comparisonDifference}
                  comparisonVatDifference={comparisonVatDifference}
                  comparisonName={comparisonName}
                  paidAmount={paidAmount}
                  globalAdjustment={globalAdjustment}
                  selectedEarlyLateOptions={selectedEarlyLateOptions}
                  showBranchDropdown={showBranchDropdown}
                  showRoomDropdown={showRoomDropdown}
                  showNightlyDetails={showNightlyDetails}
                  showGlobalAdjTypeDropdown={showGlobalAdjTypeDropdown}
                  showCompareFilter={showCompareFilter}
                  filterTab={filterTab}
                  comparisonRoomId={comparisonRoomId}
                  compareBranchIds={compareBranchIds}
                  compareRoomIds={compareRoomIds}
                  onToggleBranchDropdown={handleToggleBranchDropdown}
                  onSelectBranch={handleSelectBranch}
                  onToggleRoomDropdown={handleToggleRoomDropdown}
                  onSelectRoom={setSelectedRoomId}
                  onToggleDatePicker={handleToggleDatePicker}
                  onChangeDate={handleChangeDate}
                  onCloseDatePicker={handleCloseDatePicker}
                  onToggleGlobalAdjDropdown={handleToggleGlobalAdjDropdown}
                  onCloseGlobalAdjDropdown={handleCloseGlobalAdjDropdown}
                  onGlobalAdjTypeChange={handleGlobalAdjTypeChange}
                  onGlobalAdjAmountChange={handleGlobalAdjAmountChange}
                  onToggleGlobalAdjPercentage={handleToggleGlobalAdjPercentage}
                  onPaidAmountChange={setPaidAmount}
                  onToggleNightlyDetails={handleToggleNightlyDetails}
                  onToggleEarlyLateOption={toggleEarlyLateOption}
                  onToggleCompareFilter={handleToggleCompareFilter}
                  onCloseCompareFilter={handleCloseCompareFilter}
                  onSetFilterTab={setFilterTab}
                  onToggleBranchFilter={handleToggleBranchFilter}
                  onToggleRoomFilter={handleToggleRoomFilter}
                  onSelectAllCompare={handleSelectAllCompare}
                  onDeselectAllCompare={handleDeselectAllCompare}
                  onSelectComparisonRoom={handleSelectComparisonRoom}
                  formatCurrency={formatCurrency}
                />
              ) : (
                <MultiRoomView
                  serviceRules={serviceRules}
                  promotions={stayDiscounts}
                  onToggleManualPromotion={handleToggleManualPromotion}
                  rooms={multiRooms}
                  branches={branches}
                  roomTypes={roomTypes}
                  summary={multiRoomSummary}
                  globalAdjustment={globalAdjustment}
                  includeVAT={includeVAT}
                  vatRate={vatRate}
                  showGlobalAdjTypeDropdown={showGlobalAdjTypeDropdown}
                  onAddRoom={handleAddMultiRoom}
                  onDuplicateRoom={handleDuplicateMultiRoom}
                  onRemoveRoom={handleRemoveMultiRoom}
                  onUpdateRoom={handleUpdateMultiRoom}
                  onToggleEarlyLate={handleToggleMultiEarlyLate}
                  onToggleGlobalAdjDropdown={handleToggleGlobalAdjDropdown}
                  onCloseGlobalAdjDropdown={handleCloseGlobalAdjDropdown}
                  onGlobalAdjTypeChange={handleGlobalAdjTypeChange}
                  onGlobalAdjAmountChange={handleGlobalAdjAmountChange}
                  onToggleGlobalAdjPercentage={handleToggleGlobalAdjPercentage}
                  onToggleIncludeRoom={handleToggleIncludeRoom}
                  formatCurrency={formatCurrency}
                />
              )
            ) : (
              <ItemsView
                items={items}
                selectedQuantities={selectedQuantities}
                onChangeQuantity={onChangeQuantity}
                formatCurrency={formatCurrency}
              />
            )}
          </FeatureBoundary>
        ))}
      </main>

      <footer className="max-w-5xl mx-auto px-4 py-8 text-center text-xs text-slate-400">
        <p>© 2026 Siris Residences</p>
      </footer>
    </div>
  );
}
