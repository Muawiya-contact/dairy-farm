export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          active: boolean
          created_at: string
          id: string
          is_farm_cash: boolean
          is_owner: boolean
          kind: string
          name: string
          opening_balance: number
          opening_date: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          is_farm_cash?: boolean
          is_owner?: boolean
          kind: string
          name: string
          opening_balance?: number
          opening_date?: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          is_farm_cash?: boolean
          is_owner?: boolean
          kind?: string
          name?: string
          opening_balance?: number
          opening_date?: string
          sort_order?: number
        }
        Relationships: []
      }
      animal_care_tasks: {
        Row: {
          animal_id: string
          category: string
          completed_date: string | null
          completion_notes: string | null
          created_at: string
          due_date: string
          id: string
          notes: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          category: string
          completed_date?: string | null
          completion_notes?: string | null
          created_at?: string
          due_date: string
          id?: string
          notes?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          animal_id?: string
          category?: string
          completed_date?: string | null
          completion_notes?: string | null
          created_at?: string
          due_date?: string
          id?: string
          notes?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "animal_care_tasks_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_care_tasks_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      animal_feed_entries: {
        Row: {
          animal_id: string
          created_at: string
          feed_date: string
          id: string
          inventory_item_id: string
          note: string | null
          quantity: number
          request_id: string
          request_payload: NonNullable<Json>
          stock_movement_id: string
          stock_quantity: number
          stock_unit: string
          supersedes_id: string | null
          unit: string
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          created_at?: string
          feed_date: string
          id?: string
          inventory_item_id: string
          note?: string | null
          quantity: number
          request_id: string
          request_payload: NonNullable<Json>
          stock_movement_id: string
          stock_quantity: number
          stock_unit: string
          supersedes_id?: string | null
          unit: string
        }
        Update: {
          animal_id?: string
          created_at?: string
          feed_date?: string
          id?: string
          inventory_item_id?: string
          note?: string | null
          quantity?: number
          request_id?: string
          request_payload?: NonNullable<Json>
          stock_movement_id?: string
          stock_quantity?: number
          stock_unit?: string
          supersedes_id?: string | null
          unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "animal_feed_entries_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_feed_entries_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_feed_entries_inventory_item_id_fkey"
            columns: ["inventory_item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_feed_entries_stock_movement_id_fkey"
            columns: ["stock_movement_id"]
            isOneToOne: true
            referencedRelation: "inventory_movements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_feed_entries_supersedes_id_fkey"
            columns: ["supersedes_id"]
            isOneToOne: false
            referencedRelation: "animal_feed_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      animal_milk: {
        Row: {
          animal_id: string
          id: string
          litres: number
          shift_id: string
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          id?: string
          litres: number
          shift_id: string
        }
        Update: {
          animal_id?: string
          id?: string
          litres?: number
          shift_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "animal_milk_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_milk_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_milk_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "milk_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      animal_weight_records: {
        Row: {
          animal_id: string
          created_at: string
          id: string
          notes: string | null
          weight_date: string
          weight_kg: number
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          created_at?: string
          id?: string
          notes?: string | null
          weight_date: string
          weight_kg: number
        }
        Update: {
          animal_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          weight_date?: string
          weight_kg?: number
        }
        Relationships: [
          {
            foreignKeyName: "animal_weight_records_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animal_weight_records_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      animals: {
        Row: {
          arrival_date: string | null
          birth_date: string | null
          breed: string | null
          category: string
          created_at: string
          estimated_age_months_at_arrival: number | null
          exit_date: string | null
          exit_reason: string | null
          herd_status: string | null
          id: string
          is_demo: boolean
          life_status: string
          milking_status: string
          mother_id: string | null
          name: string | null
          notes: string | null
          photo_path: string | null
          photo_thumb_path: string | null
          purchase_date: string | null
          purchase_location: string | null
          purchase_price: number | null
          sale_price: number | null
          seller_name: string | null
          sex: string
          sire: string | null
          source: string
          species: string
          tag: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arrival_date?: string | null
          birth_date?: string | null
          breed?: string | null
          category?: string
          created_at?: string
          estimated_age_months_at_arrival?: number | null
          exit_date?: string | null
          exit_reason?: string | null
          herd_status?: string | null
          id?: string
          is_demo?: boolean
          life_status?: string
          milking_status?: string
          mother_id?: string | null
          name?: string | null
          notes?: string | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          purchase_date?: string | null
          purchase_location?: string | null
          purchase_price?: number | null
          sale_price?: number | null
          seller_name?: string | null
          sex?: string
          sire?: string | null
          source?: string
          species?: string
          tag: string
          updated_at?: string
        }
        Update: {
          arrival_date?: string | null
          birth_date?: string | null
          breed?: string | null
          category?: string
          created_at?: string
          estimated_age_months_at_arrival?: number | null
          exit_date?: string | null
          exit_reason?: string | null
          herd_status?: string | null
          id?: string
          is_demo?: boolean
          life_status?: string
          milking_status?: string
          mother_id?: string | null
          name?: string | null
          notes?: string | null
          photo_path?: string | null
          photo_thumb_path?: string | null
          purchase_date?: string | null
          purchase_location?: string | null
          purchase_price?: number | null
          sale_price?: number | null
          seller_name?: string | null
          sex?: string
          sire?: string | null
          source?: string
          species?: string
          tag?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "animals_mother_id_fkey"
            columns: ["mother_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animals_mother_id_fkey"
            columns: ["mother_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      calving_offspring: {
        Row: {
          animal_id: string | null
          birth_order: number
          birth_weight_kg: number | null
          calving_id: string
          created_at: string
          id: string
          notes: string | null
          outcome: string
          sex: string | null
          tag_at_birth: string | null
        }
        ComputedFields: never
        Insert: {
          animal_id?: string | null
          birth_order: number
          birth_weight_kg?: number | null
          calving_id: string
          created_at?: string
          id?: string
          notes?: string | null
          outcome: string
          sex?: string | null
          tag_at_birth?: string | null
        }
        Update: {
          animal_id?: string | null
          birth_order?: number
          birth_weight_kg?: number | null
          calving_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          outcome?: string
          sex?: string | null
          tag_at_birth?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calving_offspring_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: true
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calving_offspring_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: true
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calving_offspring_calving_id_fkey"
            columns: ["calving_id"]
            isOneToOne: false
            referencedRelation: "calvings"
            referencedColumns: ["id"]
          },
        ]
      }
      calvings: {
        Row: {
          animal_id: string
          calf_id: string | null
          calving_date: string
          created_at: string
          ease_score: number | null
          id: string
          insemination_id: string | null
          notes: string | null
          outcome: string
          request_hash: string | null
          request_id: string | null
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          calf_id?: string | null
          calving_date: string
          created_at?: string
          ease_score?: number | null
          id?: string
          insemination_id?: string | null
          notes?: string | null
          outcome?: string
          request_hash?: string | null
          request_id?: string | null
        }
        Update: {
          animal_id?: string
          calf_id?: string | null
          calving_date?: string
          created_at?: string
          ease_score?: number | null
          id?: string
          insemination_id?: string | null
          notes?: string | null
          outcome?: string
          request_hash?: string | null
          request_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "calvings_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calvings_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calvings_calf_id_fkey"
            columns: ["calf_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calvings_calf_id_fkey"
            columns: ["calf_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calvings_insemination_id_fkey"
            columns: ["insemination_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["insemination_id"]
          },
          {
            foreignKeyName: "calvings_insemination_id_fkey"
            columns: ["insemination_id"]
            isOneToOne: false
            referencedRelation: "inseminations"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_counts: {
        Row: {
          account_id: string
          count_date: string
          counted_amount: number
          created_at: string
          difference: number
          expected_balance: number
          id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          count_date: string
          counted_amount: number
          created_at?: string
          difference: number
          expected_balance: number
          id?: string
          reason?: string | null
        }
        Update: {
          account_id?: string
          count_date?: string
          counted_amount?: number
          created_at?: string
          difference?: number
          expected_balance?: number
          id?: string
          reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cash_counts_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      company_bills: {
        Row: {
          amount: number
          created_at: string
          customer_id: string
          from_date: string
          id: string
          litres: number
          notes: string | null
          to_date: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          customer_id: string
          from_date: string
          id?: string
          litres: number
          notes?: string | null
          to_date: string
        }
        Update: {
          amount?: number
          created_at?: string
          customer_id?: string
          from_date?: string
          id?: string
          litres?: number
          notes?: string | null
          to_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "company_bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "company_bills_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_balance_adjustments: {
        Row: {
          actor_id: string | null
          adjustment_date: string
          balance_change: number
          created_at: string
          customer_id: string
          id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          adjustment_date: string
          balance_change: number
          created_at?: string
          customer_id: string
          id: string
          reason: string
        }
        Update: {
          actor_id?: string | null
          adjustment_date?: string
          balance_change?: number
          created_at?: string
          customer_id?: string
          id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_balance_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "customer_balance_adjustments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_closures: {
        Row: {
          actor_id: string | null
          amount: number
          closed_date: string
          created_at: string
          customer_id: string
          id: string
          payment_id: string | null
          reason: string
          reopened_at: string | null
          settlement_kind: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount: number
          closed_date: string
          created_at?: string
          customer_id: string
          id?: string
          payment_id?: string | null
          reason: string
          reopened_at?: string | null
          settlement_kind: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          closed_date?: string
          created_at?: string
          customer_id?: string
          id?: string
          payment_id?: string | null
          reason?: string
          reopened_at?: string | null
          settlement_kind?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_closures_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "customer_closures_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_closures_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: true
            referencedRelation: "payments"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_rates: {
        Row: {
          customer_id: string
          effective_from: string
          id: string
          rate: number
        }
        ComputedFields: never
        Insert: {
          customer_id: string
          effective_from: string
          id?: string
          rate: number
        }
        Update: {
          customer_id?: string
          effective_from?: string
          id?: string
          rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "customer_rates_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "customer_rates_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          active: boolean
          created_at: string
          default_evening: number
          default_morning: number
          default_noon: number
          free_reason: string | null
          id: string
          is_local: boolean
          kind: string
          name: string
          notes: string | null
          opening_balance: number
          opening_date: string
          phone: string | null
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          default_evening?: number
          default_morning?: number
          default_noon?: number
          free_reason?: string | null
          id?: string
          is_local?: boolean
          kind: string
          name: string
          notes?: string | null
          opening_balance?: number
          opening_date?: string
          phone?: string | null
          sort_order?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          default_evening?: number
          default_morning?: number
          default_noon?: number
          free_reason?: string | null
          id?: string
          is_local?: boolean
          kind?: string
          name?: string
          notes?: string | null
          opening_balance?: number
          opening_date?: string
          phone?: string | null
          sort_order?: number
        }
        Relationships: []
      }
      expense_audit: {
        Row: {
          actor_id: string | null
          after_row: NonNullable<Json>
          before_row: NonNullable<Json>
          changed_at: string
          expense_id: string
          id: string
          reason: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          after_row: NonNullable<Json>
          before_row: NonNullable<Json>
          changed_at?: string
          expense_id: string
          id?: string
          reason: string
          request_id: string
        }
        Update: {
          actor_id?: string | null
          after_row?: NonNullable<Json>
          before_row?: NonNullable<Json>
          changed_at?: string
          expense_id?: string
          id?: string
          reason?: string
          request_id?: string
        }
        Relationships: []
      }
      expense_categories: {
        Row: {
          active: boolean
          id: string
          is_farm_cost: boolean
          is_salary: boolean
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id?: string
          is_farm_cost?: boolean
          is_salary?: boolean
          name: string
          sort_order?: number
        }
        Update: {
          active?: boolean
          id?: string
          is_farm_cost?: boolean
          is_salary?: boolean
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      expenses: {
        Row: {
          account_id: string
          amount: number
          category_id: string
          created_at: string
          expense_date: string
          id: string
          note: string | null
          quantity: number | null
          received_by: string | null
          revision: number
          salary_period_id: string | null
          staff_id: string | null
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          category_id: string
          created_at?: string
          expense_date: string
          id?: string
          note?: string | null
          quantity?: number | null
          received_by?: string | null
          revision?: number
          salary_period_id?: string | null
          staff_id?: string | null
          unit?: string | null
        }
        Update: {
          account_id?: string
          amount?: number
          category_id?: string
          created_at?: string
          expense_date?: string
          id?: string
          note?: string | null
          quantity?: number | null
          received_by?: string | null
          revision?: number
          salary_period_id?: string | null
          staff_id?: string | null
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "expense_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_salary_period_id_fkey"
            columns: ["salary_period_id"]
            isOneToOne: false
            referencedRelation: "salary_periods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      health_event_attachments: {
        Row: {
          content_type: string
          created_at: string
          file_name: string
          health_event_id: string
          id: string
          size_bytes: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          content_type: string
          created_at?: string
          file_name: string
          health_event_id: string
          id?: string
          size_bytes: number
          storage_path: string
        }
        Update: {
          content_type?: string
          created_at?: string
          file_name?: string
          health_event_id?: string
          id?: string
          size_bytes?: number
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_event_attachments_health_event_id_fkey"
            columns: ["health_event_id"]
            isOneToOne: false
            referencedRelation: "health_events"
            referencedColumns: ["id"]
          },
        ]
      }
      health_event_details: {
        Row: {
          current_condition: string | null
          diagnosis: string | null
          dosage: string | null
          health_event_id: string
          medicine_type: string | null
          route: string | null
          severity: string | null
          symptoms: string | null
          treatment_end_date: string | null
          treatment_start_date: string | null
        }
        ComputedFields: never
        Insert: {
          current_condition?: string | null
          diagnosis?: string | null
          dosage?: string | null
          health_event_id: string
          medicine_type?: string | null
          route?: string | null
          severity?: string | null
          symptoms?: string | null
          treatment_end_date?: string | null
          treatment_start_date?: string | null
        }
        Update: {
          current_condition?: string | null
          diagnosis?: string | null
          dosage?: string | null
          health_event_id?: string
          medicine_type?: string | null
          route?: string | null
          severity?: string | null
          symptoms?: string | null
          treatment_end_date?: string | null
          treatment_start_date?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_event_details_health_event_id_fkey"
            columns: ["health_event_id"]
            isOneToOne: true
            referencedRelation: "health_events"
            referencedColumns: ["id"]
          },
        ]
      }
      health_events: {
        Row: {
          animal_id: string
          cost: number
          created_at: string
          event_date: string
          expense_id: string | null
          id: string
          kind: string
          medicine: string | null
          next_due_date: string | null
          notes: string | null
          title: string
          vet: string | null
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          cost?: number
          created_at?: string
          event_date: string
          expense_id?: string | null
          id?: string
          kind: string
          medicine?: string | null
          next_due_date?: string | null
          notes?: string | null
          title: string
          vet?: string | null
        }
        Update: {
          animal_id?: string
          cost?: number
          created_at?: string
          event_date?: string
          expense_id?: string | null
          id?: string
          kind?: string
          medicine?: string | null
          next_due_date?: string | null
          notes?: string | null
          title?: string
          vet?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_events_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_events_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_expense_fk"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
        ]
      }
      historical_records: {
        Row: {
          animal_id: string | null
          canonical_label: string | null
          charged_rs: number | null
          customer_id: string | null
          daily_credit_rs: number | null
          details: NonNullable<Json>
          farm_debit_rs: number | null
          flags: string[]
          home_debit_rs: number | null
          imported_at: string
          kind: string
          litres: number | null
          paid_rs: number | null
          record_date: string | null
          remaining_rs: number | null
          row_sha256: string
          source_cell: string
          source_file_sha256: string
          source_key: string
          source_label: string | null
          source_sheet: string
          source_workbook: string
        }
        ComputedFields: never
        Insert: {
          animal_id?: string | null
          canonical_label?: string | null
          charged_rs?: number | null
          customer_id?: string | null
          daily_credit_rs?: number | null
          details?: NonNullable<Json>
          farm_debit_rs?: number | null
          flags?: string[]
          home_debit_rs?: number | null
          imported_at?: string
          kind: string
          litres?: number | null
          paid_rs?: number | null
          record_date?: string | null
          remaining_rs?: number | null
          row_sha256: string
          source_cell: string
          source_file_sha256: string
          source_key: string
          source_label?: string | null
          source_sheet: string
          source_workbook: string
        }
        Update: {
          animal_id?: string | null
          canonical_label?: string | null
          charged_rs?: number | null
          customer_id?: string | null
          daily_credit_rs?: number | null
          details?: NonNullable<Json>
          farm_debit_rs?: number | null
          flags?: string[]
          home_debit_rs?: number | null
          imported_at?: string
          kind?: string
          litres?: number | null
          paid_rs?: number | null
          record_date?: string | null
          remaining_rs?: number | null
          row_sha256?: string
          source_cell?: string
          source_file_sha256?: string
          source_key?: string
          source_label?: string | null
          source_sheet?: string
          source_workbook?: string
        }
        Relationships: [
          {
            foreignKeyName: "historical_records_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_records_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "historical_records_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "historical_records_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      inseminations: {
        Row: {
          abortion_date: string | null
          animal_id: string
          calving_due: string
          calving_due_override: string | null
          checkup_date: string | null
          checkup_due: string
          checkup_due_override: string | null
          checkup_result: string | null
          created_at: string
          dry_off_date: string | null
          dry_off_due: string
          dry_off_due_override: string | null
          id: string
          notes: string | null
          semen_batch: string | null
          semen_name: string | null
          semen_type: string
          service_date: string
          status: string
          technician: string | null
          ultrasound_date: string | null
          ultrasound_due: string
          ultrasound_due_override: string | null
          ultrasound_result: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          abortion_date?: string | null
          animal_id: string
          calving_due: string
          calving_due_override?: string | null
          checkup_date?: string | null
          checkup_due: string
          checkup_due_override?: string | null
          checkup_result?: string | null
          created_at?: string
          dry_off_date?: string | null
          dry_off_due: string
          dry_off_due_override?: string | null
          id?: string
          notes?: string | null
          semen_batch?: string | null
          semen_name?: string | null
          semen_type?: string
          service_date: string
          status?: string
          technician?: string | null
          ultrasound_date?: string | null
          ultrasound_due: string
          ultrasound_due_override?: string | null
          ultrasound_result?: string | null
          updated_at?: string
        }
        Update: {
          abortion_date?: string | null
          animal_id?: string
          calving_due?: string
          calving_due_override?: string | null
          checkup_date?: string | null
          checkup_due?: string
          checkup_due_override?: string | null
          checkup_result?: string | null
          created_at?: string
          dry_off_date?: string | null
          dry_off_due?: string
          dry_off_due_override?: string | null
          id?: string
          notes?: string | null
          semen_batch?: string | null
          semen_name?: string | null
          semen_type?: string
          service_date?: string
          status?: string
          technician?: string | null
          ultrasound_date?: string | null
          ultrasound_due?: string
          ultrasound_due_override?: string | null
          ultrasound_result?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inseminations_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inseminations_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_categories: {
        Row: {
          active: boolean
          create_request_id: string | null
          create_request_payload: Json | null
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          name: string
          revision: number
          sort_order: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          create_request_id?: string | null
          create_request_payload?: Json | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name: string
          revision?: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          create_request_id?: string | null
          create_request_payload?: Json | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          name?: string
          revision?: number
          sort_order?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      inventory_items: {
        Row: {
          active: boolean
          base_unit: string
          category_id: string
          create_request_id: string | null
          create_request_payload: Json | null
          created_at: string
          created_by: string | null
          id: string
          item_type: string
          minimum_stock: number
          name: string
          revision: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          base_unit: string
          category_id: string
          create_request_id?: string | null
          create_request_payload?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_type: string
          minimum_stock?: number
          name: string
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          base_unit?: string
          category_id?: string
          create_request_id?: string | null
          create_request_payload?: Json | null
          created_at?: string
          created_by?: string | null
          id?: string
          item_type?: string
          minimum_stock?: number
          name?: string
          revision?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "inventory_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          account_id: string | null
          actor_id: string | null
          batch_code: string | null
          created_at: string
          entered_quantity: number
          entered_unit: string
          expense_id: string | null
          expiry_date: string | null
          id: string
          item_id: string
          movement_date: string
          movement_seq: number
          movement_type: string
          note: string | null
          purpose: string | null
          quantity_delta: number
          reason: string | null
          recorded_stock_after: number
          recorded_stock_before: number
          reference: string | null
          request_id: string
          request_payload: NonNullable<Json>
          staff_id: string | null
          stock_unit: string
          supplier: string | null
          total_amount: number | null
          unit_rate: number | null
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          actor_id?: string | null
          batch_code?: string | null
          created_at?: string
          entered_quantity: number
          entered_unit: string
          expense_id?: string | null
          expiry_date?: string | null
          id?: string
          item_id: string
          movement_date: string
          movement_seq?: number
          movement_type: string
          note?: string | null
          purpose?: string | null
          quantity_delta: number
          reason?: string | null
          recorded_stock_after: number
          recorded_stock_before: number
          reference?: string | null
          request_id: string
          request_payload: NonNullable<Json>
          staff_id?: string | null
          stock_unit: string
          supplier?: string | null
          total_amount?: number | null
          unit_rate?: number | null
        }
        Update: {
          account_id?: string | null
          actor_id?: string | null
          batch_code?: string | null
          created_at?: string
          entered_quantity?: number
          entered_unit?: string
          expense_id?: string | null
          expiry_date?: string | null
          id?: string
          item_id?: string
          movement_date?: string
          movement_seq?: number
          movement_type?: string
          note?: string | null
          purpose?: string | null
          quantity_delta?: number
          reason?: string | null
          recorded_stock_after?: number
          recorded_stock_before?: number
          reference?: string | null
          request_id?: string
          request_payload?: NonNullable<Json>
          staff_id?: string | null
          stock_unit?: string
          supplier?: string | null
          total_amount?: number | null
          unit_rate?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: true
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "inventory_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      khata_milk_receipts: {
        Row: {
          created_at: string
          customer_id: string
          details: NonNullable<Json>
          id: string
          sale_date: string
          shift: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_id: string
          details: NonNullable<Json>
          id: string
          sale_date: string
          shift: string
        }
        Update: {
          created_at?: string
          customer_id?: string
          details?: NonNullable<Json>
          id?: string
          sale_date?: string
          shift?: string
        }
        Relationships: [
          {
            foreignKeyName: "khata_milk_receipts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "khata_milk_receipts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      khata_payment_receipts: {
        Row: {
          after_balance: number
          amount: number
          before_balance: number
          created_at: string
          customer_id: string
          id: string
          method: string
          payment_date: string
        }
        ComputedFields: never
        Insert: {
          after_balance: number
          amount: number
          before_balance: number
          created_at?: string
          customer_id: string
          id: string
          method: string
          payment_date: string
        }
        Update: {
          after_balance?: number
          amount?: number
          before_balance?: number
          created_at?: string
          customer_id?: string
          id?: string
          method?: string
          payment_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "khata_payment_receipts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "khata_payment_receipts_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_deliveries: {
        Row: {
          amount: number
          amount_override: number | null
          created_at: string
          customer_id: string
          delivery_date: string
          id: string
          litres: number
          rate: number | null
          receipt_account_id: string | null
          shift: string
        }
        ComputedFields: never
        Insert: {
          amount?: number
          amount_override?: number | null
          created_at?: string
          customer_id: string
          delivery_date: string
          id?: string
          litres: number
          rate?: number | null
          receipt_account_id?: string | null
          shift: string
        }
        Update: {
          amount?: number
          amount_override?: number | null
          created_at?: string
          customer_id?: string
          delivery_date?: string
          id?: string
          litres?: number
          rate?: number | null
          receipt_account_id?: string | null
          shift?: string
        }
        Relationships: [
          {
            foreignKeyName: "milk_deliveries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "milk_deliveries_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milk_deliveries_milk_shift_fkey"
            columns: ["delivery_date", "shift"]
            isOneToOne: false
            referencedRelation: "milk_shifts"
            referencedColumns: ["milk_date", "shift"]
          },
          {
            foreignKeyName: "milk_deliveries_receipt_account_id_fkey"
            columns: ["receipt_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_dispositions: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          disposition_type: string
          id: string
          litres: number
          milk_date: string
          note: string | null
          recipient: string | null
          shift_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          created_by?: string | null
          disposition_type: string
          id?: string
          litres: number
          milk_date: string
          note?: string | null
          recipient?: string | null
          shift_id?: string | null
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          disposition_type?: string
          id?: string
          litres?: number
          milk_date?: string
          note?: string | null
          recipient?: string | null
          shift_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "milk_dispositions_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "milk_shifts"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_shift_config: {
        Row: {
          changed_at: string
          effective_from: string
          noon_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          effective_from: string
          noon_enabled: boolean
        }
        Update: {
          changed_at?: string
          effective_from?: string
          noon_enabled?: boolean
        }
        Relationships: []
      }
      milk_shifts: {
        Row: {
          created_at: string
          id: string
          milk_date: string
          mode: string
          notes: string | null
          shift: string
          total_litres: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          milk_date: string
          mode?: string
          notes?: string | null
          shift: string
          total_litres: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          milk_date?: string
          mode?: string
          notes?: string | null
          shift?: string
          total_litres?: number
          updated_at?: string
        }
        Relationships: []
      }
      milk_withdrawal_audit: {
        Row: {
          actor_id: string | null
          after_row: NonNullable<Json>
          before_row: Json | null
          changed_at: string
          id: string
          reason: string
          withdrawal_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          after_row: NonNullable<Json>
          before_row?: Json | null
          changed_at?: string
          id?: string
          reason: string
          withdrawal_id: string
        }
        Update: {
          actor_id?: string | null
          after_row?: NonNullable<Json>
          before_row?: Json | null
          changed_at?: string
          id?: string
          reason?: string
          withdrawal_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "milk_withdrawal_audit_withdrawal_id_fkey"
            columns: ["withdrawal_id"]
            isOneToOne: false
            referencedRelation: "milk_withdrawal_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      milk_withdrawal_periods: {
        Row: {
          animal_id: string
          created_at: string
          created_by: string | null
          health_event_id: string
          id: string
          starts_on: string
          until_date: string
          updated_at: string
          updated_by: string | null
          version: number
          void_reason: string | null
          voided_at: string | null
        }
        ComputedFields: never
        Insert: {
          animal_id: string
          created_at?: string
          created_by?: string | null
          health_event_id: string
          id?: string
          starts_on: string
          until_date: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Update: {
          animal_id?: string
          created_at?: string
          created_by?: string | null
          health_event_id?: string
          id?: string
          starts_on?: string
          until_date?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          void_reason?: string | null
          voided_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "milk_withdrawal_periods_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milk_withdrawal_periods_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "milk_withdrawal_periods_health_event_id_fkey"
            columns: ["health_event_id"]
            isOneToOne: true
            referencedRelation: "health_events"
            referencedColumns: ["id"]
          },
        ]
      }
      month_lock_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: string
          month: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: string
          month: string
          reason?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: string
          month?: string
          reason?: string | null
        }
        Relationships: []
      }
      month_locks: {
        Row: {
          locked_at: string
          month: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          locked_at?: string
          month: string
          note?: string | null
        }
        Update: {
          locked_at?: string
          month?: string
          note?: string | null
        }
        Relationships: []
      }
      other_income: {
        Row: {
          account_id: string
          amount: number
          animal_id: string | null
          created_at: string
          id: string
          income_date: string
          kind: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          amount: number
          animal_id?: string | null
          created_at?: string
          id?: string
          income_date: string
          kind: string
          note?: string | null
        }
        Update: {
          account_id?: string
          amount?: number
          animal_id?: string | null
          created_at?: string
          id?: string
          income_date?: string
          kind?: string
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "other_income_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "other_income_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "other_income_animal_id_fkey"
            columns: ["animal_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_audit: {
        Row: {
          action: string
          actor_id: string | null
          after_row: Json | null
          before_row: NonNullable<Json>
          changed_at: string
          customer_id: string
          id: string
          payment_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          after_row?: Json | null
          before_row: NonNullable<Json>
          changed_at?: string
          customer_id: string
          id?: string
          payment_id: string
          reason: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          after_row?: Json | null
          before_row?: NonNullable<Json>
          changed_at?: string
          customer_id?: string
          id?: string
          payment_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_audit_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "payment_audit_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          customer_id: string
          delivery_id: string | null
          id: string
          kind: string
          method: string | null
          note: string | null
          payment_date: string
          revision: number
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          created_at?: string
          customer_id: string
          delivery_id?: string | null
          id?: string
          kind?: string
          method?: string | null
          note?: string | null
          payment_date: string
          revision?: number
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          customer_id?: string
          delivery_id?: string | null
          id?: string
          kind?: string
          method?: string | null
          note?: string | null
          payment_date?: string
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "payments_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customer_balances"
            referencedColumns: ["customer_id"]
          },
          {
            foreignKeyName: "payments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_delivery_id_fkey"
            columns: ["delivery_id"]
            isOneToOne: true
            referencedRelation: "milk_deliveries"
            referencedColumns: ["id"]
          },
        ]
      }
      salary_periods: {
        Row: {
          agreed_amount: number
          created_at: string
          id: string
          salary_month: string
          staff_id: string
        }
        ComputedFields: never
        Insert: {
          agreed_amount: number
          created_at?: string
          id?: string
          salary_month: string
          staff_id: string
        }
        Update: {
          agreed_amount?: number
          created_at?: string
          id?: string
          salary_month?: string
          staff_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "salary_periods_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      settings: {
        Row: {
          calving_days: number
          calving_reminder_days: number
          checkup_days: number
          contact_phone: string
          default_milk_rate: number
          dry_off_days: number
          eid_adha_start_date: string | null
          eid_fitr_start_date: string | null
          farm_name: string
          fresh_days: number
          go_live_date: string
          gyarhwin_reminder_enabled: boolean
          hijri_date_adjustment: number
          id: number
          milk_drop_threshold_percent: number
          owner_name: string
          owner_photo_path: string | null
          reminder_days: number
          ultrasound_days: number
          whatsapp_footer: string
        }
        ComputedFields: never
        Insert: {
          calving_days?: number
          calving_reminder_days?: number
          checkup_days?: number
          contact_phone?: string
          default_milk_rate?: number
          dry_off_days?: number
          eid_adha_start_date?: string | null
          eid_fitr_start_date?: string | null
          farm_name?: string
          fresh_days?: number
          go_live_date?: string
          gyarhwin_reminder_enabled?: boolean
          hijri_date_adjustment?: number
          id?: number
          milk_drop_threshold_percent?: number
          owner_name?: string
          owner_photo_path?: string | null
          reminder_days?: number
          ultrasound_days?: number
          whatsapp_footer?: string
        }
        Update: {
          calving_days?: number
          calving_reminder_days?: number
          checkup_days?: number
          contact_phone?: string
          default_milk_rate?: number
          dry_off_days?: number
          eid_adha_start_date?: string | null
          eid_fitr_start_date?: string | null
          farm_name?: string
          fresh_days?: number
          go_live_date?: string
          gyarhwin_reminder_enabled?: boolean
          hijri_date_adjustment?: number
          id?: number
          milk_drop_threshold_percent?: number
          owner_name?: string
          owner_photo_path?: string | null
          reminder_days?: number
          ultrasound_days?: number
          whatsapp_footer?: string
        }
        Relationships: []
      }
      staff: {
        Row: {
          active: boolean
          address: string | null
          created_at: string
          email: string | null
          id: string
          joined_on: string
          monthly_salary: number
          name: string
          phone: string | null
          photo_path: string | null
          retired_on: string | null
          role: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          joined_on?: string
          monthly_salary?: number
          name: string
          phone?: string | null
          photo_path?: string | null
          retired_on?: string | null
          role?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          created_at?: string
          email?: string | null
          id?: string
          joined_on?: string
          monthly_salary?: number
          name?: string
          phone?: string | null
          photo_path?: string | null
          retired_on?: string | null
          role?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      staff_private: {
        Row: {
          cnic: string | null
          cnic_back_path: string | null
          cnic_front_path: string | null
          staff_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cnic?: string | null
          cnic_back_path?: string | null
          cnic_front_path?: string | null
          staff_id: string
          updated_at?: string
        }
        Update: {
          cnic?: string | null
          cnic_back_path?: string | null
          cnic_front_path?: string | null
          staff_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_private_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: true
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      staff_transactions: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          created_by: string | null
          expense_id: string | null
          id: string
          kind: string
          note: string | null
          salary_month: string | null
          staff_id: string
          txn_date: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          created_at?: string
          created_by?: string | null
          expense_id?: string | null
          id?: string
          kind: string
          note?: string | null
          salary_month?: string | null
          staff_id: string
          txn_date: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          created_by?: string | null
          expense_id?: string | null
          id?: string
          kind?: string
          note?: string | null
          salary_month?: string | null
          staff_id?: string
          txn_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "staff_transactions_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_transactions_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: true
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "staff_transactions_staff_id_fkey"
            columns: ["staff_id"]
            isOneToOne: false
            referencedRelation: "staff"
            referencedColumns: ["id"]
          },
        ]
      }
      transfers: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          from_account_id: string
          id: string
          note: string | null
          to_account_id: string
          transfer_date: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          from_account_id: string
          id?: string
          note?: string | null
          to_account_id: string
          transfer_date: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          from_account_id?: string
          id?: string
          note?: string | null
          to_account_id?: string
          transfer_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfers_from_account_id_fkey"
            columns: ["from_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      user_locale_preferences: {
        Row: {
          locale: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          locale?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          locale?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      animal_status: {
        Row: {
          birth_date: string | null
          breed: string | null
          breeding_status: string | null
          calving_due: string | null
          category: string | null
          checkup_due: string | null
          days_in_milk: number | null
          dry_off_due: string | null
          id: string | null
          insem_status: string | null
          insemination_id: string | null
          last_calving_date: string | null
          milking_status: string | null
          mother_id: string | null
          name: string | null
          semen_name: string | null
          semen_type: string | null
          service_date: string | null
          sex: string | null
          species: string | null
          tag: string | null
          ultrasound_due: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "animals_mother_id_fkey"
            columns: ["mother_id"]
            isOneToOne: false
            referencedRelation: "animal_status"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "animals_mother_id_fkey"
            columns: ["mother_id"]
            isOneToOne: false
            referencedRelation: "animals"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_balances: {
        Row: {
          balance: number | null
          customer_id: string | null
          kind: string | null
          last_payment_date: string | null
          name: string | null
        }
        ComputedFields: never
        Insert: {
          balance?: never
          customer_id?: string | null
          kind?: string | null
          last_payment_date?: never
          name?: string | null
        }
        Update: {
          balance?: never
          customer_id?: string | null
          kind?: string | null
          last_payment_date?: never
          name?: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      account_balance_on: {
        Args: { p_account: string; p_date: string }
        Returns: number
      }
      account_entries: {
        Args: { p_account: string }
        Returns: {
          description: string
          entry_date: string
          entry_kind: string
          money_in: number
          money_out: number
          ref_id: string
        }[]
      }
      account_month_summary: {
        Args: { p_month: string }
        Returns: {
          account_id: string
          closing: number
          is_farm_cash: boolean
          kind: string
          money_in: number
          money_out: number
          name: string
          opening: number
        }[]
      }
      animal_breeding_alerts: {
        Args: { p_today: string }
        Returns: {
          alert_kind: string
          animal_id: string
          days_left: number
          due_date: string
          message: string
          severity: string
          tag: string
        }[]
      }
      animal_care_alerts: {
        Args: { p_today: string }
        Returns: {
          alert_kind: string
          animal_id: string
          days_left: number
          due_date: string
          message: string
          severity: string
          tag: string
        }[]
      }
      animal_workspace: {
        Args: {
          p_max_age: number
          p_min_age: number
          p_page: number
          p_search: string
          p_sexes: string[]
          p_sort: string
          p_species: string
          p_status: string
          p_tab: string
          p_weights: boolean
        }
        Returns: Json
      }
      assert_kharcha_report_period: {
        Args: { p_from: string; p_to: string }
        Returns: undefined
      }
      assert_report_period: {
        Args: { p_from: string; p_to: string }
        Returns: undefined
      }
      assistant_for_auth_user: {
        Args: { p_auth_user_id: string }
        Returns: {
          admin_id: string
          auth_user_id: string
          id: string
          internal_email: string
          is_active: boolean
          must_change_pin: boolean
          pin_hash: string
        }[]
      }
      assistant_login_allowed: {
        Args: { p_ip_address: string; p_phone: string }
        Returns: boolean
      }
      assistant_login_record: {
        Args: { p_phone: string }
        Returns: {
          auth_user_id: string
          id: string
          internal_email: string
          is_active: boolean
          must_change_pin: boolean
          pin_hash: string
        }[]
      }
      can_manage_staff_private: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      can_manage_veterinary_details: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      close_animal: {
        Args: {
          p_account_id: string
          p_animal_id: string
          p_exit_date: string
          p_reason: string
          p_sale_price: number
          p_status: string
        }
        Returns: string
      }
      close_farm_month: {
        Args: { p_month: string; p_note?: string }
        Returns: boolean
      }
      correct_animal_feed_once: {
        Args: {
          p_feed_entry_id: string
          p_item_id: string
          p_note?: string
          p_quantity: number
          p_request_id: string
          p_unit: string
        }
        Returns: string
      }
      correct_expense: {
        Args: {
          p_account: string
          p_amount: number
          p_category: string
          p_date: string
          p_id: string
          p_note: string
          p_reason: string
          p_request_id: string
          p_revision: number
        }
        Returns: number
      }
      correct_expense_with_recipient: {
        Args: {
          p_account: string
          p_amount: number
          p_category: string
          p_date: string
          p_id: string
          p_note: string
          p_reason: string
          p_received_by: string
          p_request_id: string
          p_revision: number
        }
        Returns: number
      }
      correct_manual_payment: {
        Args: {
          p_account: string
          p_amount: number
          p_date: string
          p_id: string
          p_method: string
          p_reason: string
          p_revision: number
        }
        Returns: number
      }
      correct_milk_entry_checked: {
        Args: {
          p_animals: Json
          p_date: string
          p_deliveries: Json
          p_expected_updated_at: string
          p_mode: string
          p_notes: string
          p_reason: string
          p_shift: string
          p_total: number
        }
        Returns: string
      }
      correct_milk_entry_with_dispositions: {
        Args: {
          p_animals: Json
          p_date: string
          p_deliveries: Json
          p_dispositions: Json
          p_expected_updated_at: string
          p_mode: string
          p_notes: string
          p_reason: string
          p_shift: string
          p_total: number
        }
        Returns: string
      }
      correct_milk_withdrawal: {
        Args: {
          p_expected_version: number
          p_reason: string
          p_starts_on: string
          p_until_date: string
          p_void: boolean
          p_withdrawal_id: string
        }
        Returns: number
      }
      create_assistant_member: {
        Args: {
          p_admin_id: string
          p_auth_user_id: string
          p_internal_email: string
          p_member_id: string
          p_name: string
          p_permissions: Json
          p_phone: string
          p_pin_hash: string
        }
        Returns: string
      }
      create_customer: {
        Args: {
          p_evening: number
          p_free_reason?: string
          p_kind: string
          p_morning: number
          p_name: string
          p_noon?: number
          p_opening_balance: number
          p_opening_date: string
          p_phone: string
          p_rate: number
        }
        Returns: string
      }
      create_customer_once: {
        Args: {
          p_evening: number
          p_free_reason: string
          p_kind: string
          p_morning: number
          p_name: string
          p_noon?: number
          p_opening_balance: number
          p_opening_date: string
          p_phone: string
          p_rate: number
          p_request_id: string
        }
        Returns: string
      }
      create_herd_animal: {
        Args: {
          p_birth: string
          p_sex: string
          p_species: string
          p_status: string
          p_tag: string
          p_weight: number
        }
        Returns: string
      }
      create_inventory_category_once: {
        Args: { p_description?: string; p_name: string; p_request_id: string }
        Returns: string
      }
      create_inventory_item_once: {
        Args: {
          p_base_unit: string
          p_category_id: string
          p_item_type: string
          p_minimum_stock: number
          p_name: string
          p_opening_date?: string
          p_opening_quantity?: number
          p_opening_unit?: string
          p_request_id: string
        }
        Returns: string
      }
      create_local_customer_once: {
        Args: {
          p_free_reason?: string
          p_kind: string
          p_name: string
          p_opening_date: string
          p_phone: string
          p_rate: number
          p_request_id: string
        }
        Returns: string
      }
      create_super_worker: {
        Args: {
          p_admin_id: string
          p_auth_user_id: string
          p_internal_email: string
          p_member_id: string
          p_permissions: Json
          p_pin_hash: string
          p_staff_id: string
        }
        Returns: string
      }
      customer_closure_history: {
        Args: { p_customer: string }
        Returns: {
          amount: number
          closed_date: string
          id: string
          payment_id: string
          reason: string
          reopened_at: string
          settlement_kind: string
        }[]
      }
      customer_month_report: {
        Args: { p_month: string }
        Returns: {
          active: boolean
          amount: number
          balance: number
          balance_adjustment: number
          customer_id: string
          discount: number
          free_reason: string
          kind: string
          litres: number
          name: string
          paid: number
          previous_balance: number
          refund: number
          sort_order: number
          total: number
        }[]
      }
      customer_period_ledger: {
        Args: { p_customer: string; p_from: string; p_to: string }
        Returns: {
          balance_adjustment: number
          charge: number
          credit: number
          detail: string
          discount: number
          entry_date: string
          entry_kind: string
          litres: number
          payment: number
          reference_id: string
          refund: number
          running_balance: number
        }[]
      }
      customer_period_ledger_summary: {
        Args: { p_customer: string; p_from: string; p_to: string }
        Returns: {
          balance_adjustments: number
          charges: number
          closing_balance: number
          discounts: number
          litres: number
          opening_balance: number
          payments: number
          refunds: number
        }[]
      }
      edit_cash_sale: {
        Args: {
          p_account_id: string
          p_amount: number
          p_entry_id: string
          p_expected_account_id: string
          p_expected_amount: number
          p_expected_litres: number
          p_expected_rate: number
          p_litres: number
          p_rate: number
          p_reason: string
        }
        Returns: string
      }
      expected_shifts: { Args: { p_date: string }; Returns: string[] }
      expense_month_report: {
        Args: { p_month: string }
        Returns: {
          amount: number
          category: string
          category_id: string
          is_farm_cost: boolean
          label: string
          sort_order: number
          staff_id: string
          staff_name: string
        }[]
      }
      farm_today: { Args: Record<PropertyKey, never>; Returns: string }
      final_report_cash_position: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cash_bank_account_count: number
          closing_cash_bank_balance: number
        }[]
      }
      final_report_expense_categories: {
        Args: { p_from: string; p_to: string }
        Returns: {
          amount: number
          category: string
          entries: number
          is_farm_cost: boolean
        }[]
      }
      final_report_khata: {
        Args: { p_from: string; p_to: string }
        Returns: {
          balance_adjustments: number
          charges: number
          closing_balance: number
          customer_credits: number
          customer_id: string
          discounts: number
          is_grand_total: boolean
          litres: number
          name: string
          opening_added: number
          opening_balance: number
          payments: number
          receivables_due: number
          refunds: number
          sort_order: number
          total_payable: number
        }[]
      }
      finalize_customer_khata: {
        Args: {
          p_account: string
          p_action: string
          p_customer: string
          p_date: string
          p_method: string
          p_reason: string
        }
        Returns: string
      }
      financial_report_cashflow: {
        Args: { p_from: string; p_to: string }
        Returns: {
          account_id: string
          account_kind: string
          account_name: string
          closing_balance: number
          money_paid: number
          money_received: number
          opening_amount: number
          opening_balance: number
          opening_date: string
          transfers_in: number
          transfers_out: number
        }[]
      }
      financial_report_income_rows: {
        Args: {
          p_from: string
          p_limit?: number
          p_offset?: number
          p_to: string
        }
        Returns: {
          amount: number
          animal_tag: string
          income_date: string
          income_id: string
          kind: string
          note: string
        }[]
      }
      financial_report_salary_payables: {
        Args: { p_as_of: string }
        Returns: {
          agreed_amount: number
          outstanding_amount: number
          paid_amount: number
          salary_month: string
          staff_id: string
          staff_name: string
        }[]
      }
      financial_report_trends: {
        Args: { p_from: string; p_to: string }
        Returns: {
          bucket_start: string
          cash_paid: number
          cash_received: number
          customer_collections: number
          farm_expenses: number
          home_expenses: number
          milk_income: number
          net_profit: number
          other_income: number
          total_income: number
        }[]
      }
      galla_daily_closing: {
        Args: { p_account: string; p_date: string }
        Returns: {
          account_id: string
          account_name: string
          expected_closing: number
          internal_transfers_in: number
          internal_transfers_out: number
          latest_count_date: string
          latest_count_difference: number
          latest_count_id: string
          latest_count_is_stale: boolean
          latest_count_reason: string
          latest_counted_amount: number
          money_paid: number
          money_received: number
          opening_balance: number
          other_transfers_in: number
          other_transfers_out: number
          owner_deposits: number
          owner_withdrawals: number
        }[]
      }
      herd_alerts: {
        Args: { p_today: string }
        Returns: {
          alert_kind: string
          animal_id: string
          days_left: number
          due_date: string
          message: string
          severity: string
          tag: string
        }[]
      }
      import_historical_records: { Args: { p_rows: Json }; Returns: Json }
      inventory_convert_quantity: {
        Args: { p_from_unit: string; p_quantity: number; p_to_unit: string }
        Returns: number
      }
      inventory_item_history: {
        Args: { p_from: string; p_item_id: string; p_to: string }
        Returns: {
          account_id: string
          account_name: string
          actor_id: string
          batch_code: string
          entered_quantity: number
          entered_unit: string
          expense_id: string
          expiry_date: string
          item_id: string
          movement_date: string
          movement_id: string
          movement_seq: number
          movement_type: string
          note: string
          purpose: string
          quantity_delta: number
          reason: string
          recorded_stock_after: number
          recorded_stock_before: number
          reference: string
          running_balance_after: number
          staff_id: string
          staff_name: string
          stock_unit: string
          supplier: string
          total_amount: number
          unit_rate: number
        }[]
      }
      inventory_report_summary: {
        Args: {
          p_category_id?: string
          p_from: string
          p_item_id?: string
          p_to: string
        }
        Returns: {
          active: boolean
          adjustment_in: number
          adjustment_out: number
          category_id: string
          category_name: string
          closing_stock: number
          current_low_stock: boolean
          current_out_of_stock: boolean
          current_stock: number
          item_id: string
          item_name: string
          minimum_stock: number
          opening_entries_in: number
          opening_stock: number
          purchase_amount: number
          purchases_in: number
          stock_unit: string
          usage_out: number
          wastage_out: number
        }[]
      }
      inventory_report_transactions: {
        Args: {
          p_category_id?: string
          p_from: string
          p_item_id?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_staff_id?: string
          p_to: string
          p_unassigned?: boolean
        }
        Returns: {
          account_name: string
          actor_id: string
          batch_code: string
          category_id: string
          category_name: string
          entered_quantity: number
          entered_unit: string
          expense_id: string
          expiry_date: string
          item_id: string
          item_name: string
          matched_count: number
          movement_date: string
          movement_id: string
          movement_seq: number
          movement_type: string
          note: string
          purpose: string
          quantity_delta: number
          reason: string
          reference: string
          running_balance_after: number
          staff_id: string
          staff_name: string
          stock_unit: string
          supplier: string
          total_amount: number
          unit_rate: number
        }[]
      }
      inventory_report_usage_by_staff: {
        Args: {
          p_category_id?: string
          p_from: string
          p_item_id?: string
          p_staff_id?: string
          p_to: string
          p_unassigned?: boolean
        }
        Returns: {
          category_id: string
          category_name: string
          item_id: string
          item_name: string
          staff_id: string
          staff_name: string
          stock_unit: string
          total_quantity: number
          transaction_count: number
        }[]
      }
      inventory_stock_on: {
        Args: { p_as_of: string }
        Returns: {
          active: boolean
          base_unit: string
          category_id: string
          category_name: string
          current_stock: number
          item_id: string
          item_name: string
          item_type: string
          last_movement_date: string
          low_stock: boolean
          minimum_stock: number
          out_of_stock: boolean
          revision: number
        }[]
      }
      keep_alive: { Args: Record<PropertyKey, never>; Returns: string }
      kharcha_report_category_totals: {
        Args: { p_from: string; p_recipient?: string; p_to: string }
        Returns: {
          category: string
          entry_count: number
          expense_type: string
          total_amount: number
        }[]
      }
      kharcha_report_date_bounds: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_date: string
          last_date: string
        }[]
      }
      kharcha_report_people: {
        Args: { p_from: string; p_to: string }
        Returns: {
          recipient: string
        }[]
      }
      kharcha_report_rows: {
        Args: {
          p_from: string
          p_limit?: number
          p_offset?: number
          p_recipient?: string
          p_to: string
        }
        Returns: {
          account: string
          amount: number
          category: string
          description: string
          expense_date: string
          expense_id: string
          expense_type: string
          recipient: string
        }[]
      }
      kharcha_report_summary: {
        Args: { p_from: string; p_recipient?: string; p_to: string }
        Returns: {
          entry_count: number
          farm_expenses: number
          home_expenses: number
          personal_expenses: number
          total_expenses: number
        }[]
      }
      khata_collection_summary: {
        Args: { p_date: string }
        Returns: {
          advance: number
          outstanding: number
          received: number
        }[]
      }
      khata_period_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          active: boolean
          balance_adjustments: number
          charges: number
          closing_balance: number
          customer_id: string
          discounts: number
          kind: string
          litres: number
          name: string
          opening_added: number
          opening_balance: number
          payments: number
          refunds: number
          sort_order: number
        }[]
      }
      khata_year_month_summary: {
        Args: { p_year: number }
        Returns: {
          balance_adjustments: number
          charges: number
          closing_balance: number
          discounts: number
          litres: number
          month_start: string
          payments: number
          refunds: number
        }[]
      }
      milk_day_distribution_summary: {
        Args: { p_date: string }
        Returns: {
          allocated_litres: number
          available_litres: number
          cash_litres: number
          cash_received: number
          cash_sale_amount: number
          farm_use_litres: number
          free_litres: number
          khata_amount: number
          khata_litres: number
          opening_litres: number
          produced_litres: number
          remaining_litres: number
          report_date: string
          wasted_litres: number
        }[]
      }
      milk_month_summary: {
        Args: { p_month: string }
        Returns: {
          company_slip_litres: number
          delivered: number
          difference: number
          free_litres: number
          produced: number
          sold_litres: number
        }[]
      }
      milk_report_animals: {
        Args: { p_animal?: string; p_from: string; p_to: string }
        Returns: {
          animal_id: string
          evening_litres: number
          morning_litres: number
          name: string
          noon_litres: number
          report_date: string
          tag: string
          total_litres: number
        }[]
      }
      milk_report_animals_summary: {
        Args: { p_animal?: string; p_from: string; p_to: string }
        Returns: {
          animal_id: string
          evening_litres: number
          is_grand_total: boolean
          morning_litres: number
          name: string
          noon_litres: number
          recorded_days: number
          tag: string
          total_litres: number
        }[]
      }
      milk_report_customers: {
        Args: { p_from: string; p_to: string }
        Returns: {
          charged: number
          customer_id: string
          kind: string
          litres: number
          name: string
          outstanding: number
          paid: number
          sort_order: number
        }[]
      }
      milk_report_daily: {
        Args: { p_from: string; p_to: string }
        Returns: {
          available_litres: number
          charity_litres: number
          closing_litres: number
          day_waste_reason: string
          day_wasted_litres: number
          farm_use_litres: number
          opening_litres: number
          produced_litres: number
          report_date: string
          sold_litres: number
          waste_reason: string
          wasted_litres: number
        }[]
      }
      milk_report_date_bounds: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_date: string
          last_date: string
        }[]
      }
      milk_report_distribution_daily: {
        Args: { p_from: string; p_to: string }
        Returns: {
          allocated_litres: number
          available_litres: number
          cash_litres: number
          cash_received: number
          cash_sale_amount: number
          company_bill_amount: number
          farm_use_details: Json
          farm_use_litres: number
          free_details: Json
          free_litres: number
          galla_cash_received: number
          khata_amount: number
          khata_delivery_amount: number
          khata_litres: number
          opening_litres: number
          produced_litres: number
          remaining_litres: number
          report_date: string
          total_sales_amount: number
          waste_details: Json
          wasted_litres: number
        }[]
      }
      milk_report_distribution_shifts: {
        Args: { p_from: string; p_to: string }
        Returns: {
          allocated_litres: number
          available_litres: number
          cash_litres: number
          cash_received: number
          cash_sale_amount: number
          farm_use_details: Json
          farm_use_litres: number
          free_details: Json
          free_litres: number
          galla_cash_received: number
          khata_delivery_amount: number
          khata_litres: number
          milk_shift: string
          opening_litres: number
          produced_litres: number
          remaining_litres: number
          report_date: string
          waste_details: Json
          wasted_litres: number
        }[]
      }
      milk_report_distribution_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          allocated_litres: number
          available_litres: number
          cash_litres: number
          cash_received: number
          cash_sale_amount: number
          closing_litres: number
          company_bill_amount: number
          farm_use_litres: number
          free_litres: number
          galla_cash_received: number
          khata_amount: number
          khata_delivery_amount: number
          khata_litres: number
          opening_litres: number
          outstanding_khata_amount: number
          produced_litres: number
          total_sales_amount: number
          wasted_litres: number
        }[]
      }
      milk_report_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          available_litres: number
          charity_litres: number
          closing_litres: number
          farm_use_litres: number
          opening_litres: number
          outstanding_amount: number
          produced_litres: number
          received_amount: number
          sales_amount: number
          sold_litres: number
          wasted_litres: number
        }[]
      }
      milk_shift_distribution_summary: {
        Args: { p_date: string }
        Returns: {
          allocated_litres: number
          available_litres: number
          cash_litres: number
          cash_received: number
          cash_sale_amount: number
          farm_use_litres: number
          free_litres: number
          khata_amount: number
          khata_litres: number
          milk_shift: string
          opening_litres: number
          produced_litres: number
          remaining_litres: number
          wasted_litres: number
        }[]
      }
      milk_shift_history: {
        Args: Record<PropertyKey, never>
        Returns: {
          effective_from: string
          noon_enabled: boolean
        }[]
      }
      milk_withdrawal_animals: {
        Args: { p_date: string }
        Returns: {
          animal_id: string
          name: string
          period_count: number
          tag: string
          withdrawal_until: string
        }[]
      }
      milk_withdrawal_report_distribution: {
        Args: { p_from: string; p_to: string }
        Returns: {
          held_animals: Json
          milk_shift: string
          report_date: string
          withheld_litres: number
        }[]
      }
      my_farm_access: { Args: Record<PropertyKey, never>; Returns: Json }
      noon_enabled_on: { Args: { p_date: string }; Returns: boolean }
      owner_transfer_bounds: {
        Args: Record<PropertyKey, never>
        Returns: {
          first_date: string
          last_date: string
        }[]
      }
      owner_transfer_rows: {
        Args: {
          p_from: string
          p_limit?: number
          p_offset?: number
          p_to: string
        }
        Returns: {
          amount: number
          direction: string
          farm_account_id: string
          farm_account_name: string
          note: string
          owner_account_id: string
          owner_account_name: string
          recorded_by: string
          transfer_date: string
          transfer_id: string
        }[]
      }
      owner_transfer_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          deposit_count: number
          net_amount: number
          total_deposits: number
          total_withdrawals: number
          withdrawal_count: number
        }[]
      }
      pnl_month: {
        Args: { p_month: string }
        Returns: {
          farm_expenses: number
          milk_income: number
          other_income: number
          personal_expenses: number
          profit: number
          total_income: number
        }[]
      }
      rate_on: { Args: { p_customer: string; p_day: string }; Returns: number }
      reconcile_milk_withdrawal_dispositions: {
        Args: { p_from: string; p_to: string }
        Returns: undefined
      }
      record_animal_feed_once: {
        Args: {
          p_animal_id: string
          p_feed_date: string
          p_item_id: string
          p_note?: string
          p_quantity: number
          p_request_id: string
          p_unit: string
        }
        Returns: string
      }
      record_assistant_login_attempt: {
        Args: { p_ip_address: string; p_phone: string }
        Returns: undefined
      }
      record_calving: {
        Args: {
          p_calving_date: string
          p_insemination_id: string
          p_notes?: string
          p_outcome: string
        }
        Returns: string
      }
      record_calving_with_offspring: {
        Args: {
          p_calving_date: string
          p_ease_score?: number
          p_insemination_id: string
          p_notes?: string
          p_offspring: Json
          p_request_id: string
        }
        Returns: string
      }
      record_customer_balance_adjustment: {
        Args: {
          p_balance_change: number
          p_customer: string
          p_date: string
          p_id: string
          p_reason: string
        }
        Returns: string
      }
      record_detailed_health_event: {
        Args: {
          p_account_id: string
          p_animal_id: string
          p_category_id: string
          p_cost: number
          p_current_condition: string
          p_diagnosis: string
          p_dosage: string
          p_event_date: string
          p_kind: string
          p_medicine: string
          p_medicine_type: string
          p_next_due_date: string
          p_notes: string
          p_route: string
          p_severity: string
          p_symptoms: string
          p_title: string
          p_treatment_end_date: string
          p_treatment_start_date: string
          p_vet: string
        }
        Returns: string
      }
      record_health_event: {
        Args: {
          p_account_id: string
          p_animal_id: string
          p_category_id: string
          p_cost: number
          p_event_date: string
          p_kind: string
          p_next_due_date: string
          p_title: string
        }
        Returns: string
      }
      record_inventory_adjustment: {
        Args: {
          p_direction: number
          p_item_id: string
          p_movement_date: string
          p_movement_type: string
          p_note?: string
          p_quantity: number
          p_reason: string
          p_request_id: string
          p_unit: string
        }
        Returns: string
      }
      record_inventory_purchase: {
        Args: {
          p_account_id: string
          p_batch_code?: string
          p_expense_category_id: string
          p_expiry_date?: string
          p_item_id: string
          p_movement_date: string
          p_note?: string
          p_quantity: number
          p_reference?: string
          p_request_id: string
          p_supplier?: string
          p_total_amount: number
          p_unit: string
          p_unit_rate: number
        }
        Returns: string
      }
      record_inventory_usage: {
        Args: {
          p_item_id: string
          p_movement_date: string
          p_note?: string
          p_purpose: string
          p_quantity: number
          p_request_id: string
          p_staff_id?: string
          p_unit: string
        }
        Returns: string
      }
      record_staff_transaction: {
        Args: {
          p_account_id?: string
          p_amount: number
          p_date: string
          p_id: string
          p_kind: string
          p_note?: string
          p_salary_month?: string
          p_staff_id: string
        }
        Returns: string
      }
      record_super_worker_login: {
        Args: { p_member_id: string }
        Returns: undefined
      }
      record_treatment_withdrawal_event: {
        Args: {
          p_account_id: string
          p_animal_id: string
          p_category_id: string
          p_cost: number
          p_current_condition: string
          p_diagnosis: string
          p_dosage: string
          p_event_date: string
          p_kind: string
          p_medicine: string
          p_medicine_type: string
          p_next_due_date: string
          p_notes: string
          p_route: string
          p_severity: string
          p_symptoms: string
          p_title: string
          p_treatment_end_date: string
          p_treatment_start_date: string
          p_vet: string
          p_withdrawal_starts_on: string
          p_withdrawal_until: string
        }
        Returns: string
      }
      reopen_customer_khata: {
        Args: { p_customer: string }
        Returns: undefined
      }
      reopen_farm_month: {
        Args: { p_month: string; p_reason: string }
        Returns: boolean
      }
      report_period_customers: {
        Args: { p_from: string; p_to: string }
        Returns: {
          balance_adjustment: number
          charged: number
          customer_id: string
          discount: number
          kind: string
          litres: number
          name: string
          paid: number
          period_balance_change: number
          refund: number
          sort_order: number
        }[]
      }
      report_period_expenses: {
        Args: { p_from: string; p_to: string }
        Returns: {
          account: string
          amount: number
          category: string
          expense_date: string
          is_farm_cost: boolean
          note: string
        }[]
      }
      report_period_summary: {
        Args: { p_from: string; p_to: string }
        Returns: {
          cash_collected: number
          delivered: number
          farm_expenses: number
          free_litres: number
          home_expenses: number
          milk_income: number
          other_income: number
          produced: number
          profit: number
          sold_litres: number
        }[]
      }
      save_khata_milk_sale: {
        Args: {
          p_account: string
          p_advance: number
          p_customer: string
          p_date: string
          p_id: string
          p_litres: number
          p_payment_date: string
          p_rate: number
          p_received: number
          p_shift: string
          p_version: string
        }
        Returns: Json
      }
      save_milk_day_waste: {
        Args: { p_date: string; p_reason: string; p_wasted_litres: number }
        Returns: undefined
      }
      save_milk_entry: {
        Args: {
          p_animals: Json
          p_date: string
          p_deliveries: Json
          p_mode: string
          p_shift: string
          p_total: number
        }
        Returns: string
      }
      save_milk_entry_checked: {
        Args: {
          p_animals: Json
          p_date: string
          p_deliveries: Json
          p_expected_updated_at: string
          p_mode: string
          p_notes: string
          p_shift: string
          p_total: number
        }
        Returns: string
      }
      save_milk_entry_with_dispositions: {
        Args: {
          p_animals: Json
          p_date: string
          p_deliveries: Json
          p_dispositions: Json
          p_expected_updated_at: string
          p_mode: string
          p_notes: string
          p_shift: string
          p_total: number
        }
        Returns: string
      }
      set_noon_milk: { Args: { p_enabled: boolean }; Returns: boolean }
      staging_demo_assistant_auth_user: {
        Args: { p_admin_id: string; p_member_id: string }
        Returns: {
          auth_user_id: string
          id: string
        }[]
      }
      staging_demo_team_members: {
        Args: { p_admin_id: string }
        Returns: {
          created_at: string
          id: string
          is_active: boolean
          last_login_at: string
          must_change_pin: boolean
          name: string
          permissions: Json
          phone: string
          photo_path: string
          role_preset: string
          staff_id: string
        }[]
      }
      subscription_status: {
        Args: Record<PropertyKey, never>
        Returns: {
          days_remaining: number
          expires_on: string
          farm_date: string
          read_only: boolean
        }[]
      }
      super_workers_for_admin: {
        Args: Record<PropertyKey, never>
        Returns: {
          is_super_worker: boolean
          last_login_at: string
          login_enabled: boolean
          member_id: string
          must_change_pin: boolean
          permissions: Json
          role_preset: string
          staff_id: string
        }[]
      }
      team_admin_for_user: { Args: { p_user_id: string }; Returns: boolean }
      team_members_for_admin: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          id: string
          is_active: boolean
          last_login_at: string
          must_change_pin: boolean
          name: string
          permissions: Json
          phone: string
          photo_path: string
          role_preset: string
          staff_id: string
        }[]
      }
      update_assistant_member: {
        Args: {
          p_admin_id: string
          p_is_active: boolean
          p_member_id: string
          p_name: string
          p_permissions: Json
          p_photo_path?: string
          p_pin_hash?: string
          p_role_preset: string
        }
        Returns: boolean
      }
      update_assistant_pin: {
        Args: { p_auth_user_id: string; p_pin_hash: string }
        Returns: boolean
      }
      update_inventory_category: {
        Args: {
          p_active: boolean
          p_category_id: string
          p_description: string
          p_name: string
          p_revision: number
        }
        Returns: boolean
      }
      update_inventory_item: {
        Args: {
          p_active: boolean
          p_base_unit: string
          p_category_id: string
          p_item_id: string
          p_item_type: string
          p_minimum_stock: number
          p_name: string
          p_revision: number
        }
        Returns: boolean
      }
      void_manual_payment: {
        Args: { p_id: string; p_reason: string; p_revision: number }
        Returns: undefined
      }
      worker_profile_summary: {
        Args: { p_month?: string; p_staff: string }
        Returns: {
          loan_repaid: number
          loan_taken: number
          monthly_salary: number
          outstanding_loan: number
          salary_due: number
          salary_paid: number
          salary_remaining: number
          salary_status: string
        }[]
      }
      worker_profile_transactions: {
        Args: { p_from?: string; p_staff: string; p_to?: string }
        Returns: {
          account_id: string
          account_name: string
          amount: number
          created_at: string
          description: string
          entry_date: string
          entry_type: string
          fixed_salary: number
          ref_id: string
          salary_month: string
        }[]
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
