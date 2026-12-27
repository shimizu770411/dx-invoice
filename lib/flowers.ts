import apiClient from './api'
import type { FlowerPaymentMethod } from './flowerFields'
import type { FlowerFormData } from '@/app/(protected)/flowers/schemas/FlowerFormSchema'

export interface FamilyNameSource {
    estimateDisplayName: string | null
    deceasedLastName: string | null
    deceasedName: string
}

/** 喪家名を取得する。案件に喪家名が入力されていない場合は故人の姓、それも未入力なら死亡者名をそのまま返す */
export function getFamilyName(customer: FamilyNameSource): string {
    if (customer.estimateDisplayName) return customer.estimateDisplayName
    if (customer.deceasedLastName) return customer.deceasedLastName
    return customer.deceasedName
}

export interface Flower {
    id: string
    customerId: string
    requesterName: string
    labelName?: string | null
    // 2026-12 に名札へ統合。古いデータだけ値がある（表示は buildFlowerLabelText で名札とつなぐ）
    jointNames?: string | null
    // 種類（生花・花輪など。供花一覧の印刷に出す）
    kind?: string
    // 振込以外では空のことがある
    billToName?: string | null
    billToAddress?: string | null
    billToTel?: string | null
    // 宛名の敬称（様・御中）と数量の単位（基・対）。請求書・領収書に出す
    billToHonorific?: string
    deliveryTo?: string | null
    amount: number
    unit?: string
    paymentMethod: FlowerPaymentMethod
    flowerBillingTargetId?: string | null
    // 入金は供花1件ごと（一覧の取得時に付く）。領収№は最新の入金記録のもの
    isPaid?: boolean
    paidAt?: string | null
    receiptNo?: string | null
    // 領収書を承認した人と日時（入金済みのときだけ。取扱者印に印影を出す。lib/flowerReceiptApproval.ts）
    receiptApprovedBy?: { name: string; sealImageUrl?: string | null } | null
    receiptApprovedAt?: string | null
}

// 供花一覧（請求先でまとめない。登録順）
export async function getFlowerList(customerId: string): Promise<Flower[]> {
    const response = await apiClient.get<Flower[]>(`/flowers/customers/${customerId}/flowers`)
    return response.data ?? []
}

export async function getFlower(id: string): Promise<Flower> {
    const response = await apiClient.get<Flower>(`/flowers/${id}`)
    return response.data
}

export async function createFlower(customerId: string, data: FlowerFormData): Promise<Flower> {
    const response = await apiClient.post(`/flowers/customers/${customerId}/flowers`, data)
    return response.data
}

export async function updateFlower(id: string, data: FlowerFormData): Promise<Flower> {
    const response = await apiClient.put(`/flowers/${id}`, data)
    return response.data
}

export async function deleteFlower(id: string): Promise<void> {
    await apiClient.delete(`/flowers/${id}`)
}
