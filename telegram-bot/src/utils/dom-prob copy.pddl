(define (problem plan_1)
  (:domain student-sprints-discrete)

  (:objects
    AN-1 AN-2 AN-3 AN-4 AN-5 AN-6 
    DS-1 DS-2 DS-3 DS-4 DS-5 DS-6 
    DEV-1 DEV-2 DEV-3 DEV-4 DEV-5 DEV-6 DEV-7 
    TST-1 TST-2 TST-3 TST-4 TST-5 TST-6 
    DOC-1 DOC-2 DOC-3 DOC-4 DOC-5 DOC-6 - task
    paublanco pauupc - student
  )

  (:init
    ;; ==========================================
    ;; ESTAT DE LES TASQUES (ESTAT, COST I TEMPS)
    ;; ==========================================

    ;; --- AN (Analysis) ---
    (not-started AN-1) (= (task-cost AN-1) 5) (= (task-end-time AN-1) 0)
    (not-started AN-2) (= (task-cost AN-2) 5) (= (task-end-time AN-2) 0)
    (not-started AN-3) (= (task-cost AN-3) 5) (= (task-end-time AN-3) 0)
    (not-started AN-4) (= (task-cost AN-4) 5) (= (task-end-time AN-4) 0)
    (not-started AN-5) (= (task-cost AN-5) 5) (= (task-end-time AN-5) 0)
    (not-started AN-6) (= (task-cost AN-6) 5) (= (task-end-time AN-6) 0)

    ; ;; --- DS (Design) ---
    (not-started DS-1) (= (task-cost DS-1) 5) (= (task-end-time DS-1) 0)
    (not-started DS-2) (= (task-cost DS-2) 5) (= (task-end-time DS-2) 0)
    (not-started DS-3) (= (task-cost DS-3) 5) (= (task-end-time DS-3) 0)
    (not-started DS-4) (= (task-cost DS-4) 5) (= (task-end-time DS-4) 0)
    (not-started DS-5) (= (task-cost DS-5) 5) (= (task-end-time DS-5) 0)
    (not-started DS-6) (= (task-cost DS-6) 5) (= (task-end-time DS-6) 0)

    ; ;; --- DEV (Development) ---
    ; (not-started DEV-1) (= (task-cost DEV-1) 8) (= (task-end-time DEV-1) 0)
    ; (not-started DEV-2) (= (task-cost DEV-2) 8) (= (task-end-time DEV-2) 0)
    ; (not-started DEV-3) (= (task-cost DEV-3) 8) (= (task-end-time DEV-3) 0)
    ; (not-started DEV-4) (= (task-cost DEV-4) 8) (= (task-end-time DEV-4) 0)
    ; (not-started DEV-5) (= (task-cost DEV-5) 8) (= (task-end-time DEV-5) 0)
    ; (not-started DEV-6) (= (task-cost DEV-6) 8) (= (task-end-time DEV-6) 0)
    ; (not-started DEV-7) (= (task-cost DEV-7) 8) (= (task-end-time DEV-7) 0)

    ; ;; --- TST (Testing) ---
    ; (not-started TST-1) (= (task-cost TST-1) 3) (= (task-end-time TST-1) 0)
    ; (not-started TST-2) (= (task-cost TST-2) 3) (= (task-end-time TST-2) 0)
    ; (not-started TST-3) (= (task-cost TST-3) 3) (= (task-end-time TST-3) 0)
    ; (not-started TST-4) (= (task-cost TST-4) 3) (= (task-end-time TST-4) 0)
    ; (not-started TST-5) (= (task-cost TST-5) 3) (= (task-end-time TST-5) 0)
    ; (not-started TST-6) (= (task-cost TST-6) 3) (= (task-end-time TST-6) 0)

    ; ;; --- DOC (Documentation) ---
    ; (not-started DOC-1) (= (task-cost DOC-1) 3) (= (task-end-time DOC-1) 0)
    ; (not-started DOC-2) (= (task-cost DOC-2) 3) (= (task-end-time DOC-2) 0)
    ; (not-started DOC-3) (= (task-cost DOC-3) 3) (= (task-end-time DOC-3) 0)
    ; (not-started DOC-4) (= (task-cost DOC-4) 3) (= (task-end-time DOC-4) 0)
    ; (not-started DOC-5) (= (task-cost DOC-5) 3) (= (task-end-time DOC-5) 0)
    ; (not-started DOC-6) (= (task-cost DOC-6) 3) (= (task-end-time DOC-6) 0)


    ;; ==========================================
    ;; DADES DELS ESTUDIANTS
    ;; ==========================================
    (= (student-capacity paublanco) 20)
    (= (student-capacity pauupc) 20)
    
    (= (student-points-spent paublanco) 0)
    (= (student-points-spent pauupc) 0)
    
    (= (student-time-spent paublanco) 0)
    (= (student-time-spent pauupc) 0)


    ;; ==========================================
    ;; DEPENDÈNCIES (Ordenades per tasca dependent)
    ;; ==========================================
    
    ;; Dependències sobre AN (Totes depenen d'AN-1)
    (depends-on AN-2 AN-1)
    (depends-on AN-3 AN-1)
    (depends-on AN-4 AN-1)
    (depends-on AN-5 AN-1)
    (depends-on AN-6 AN-1)
    
    ; ;; Dependències sobre DS
    (depends-on DS-1 AN-1) (depends-on DS-1 AN-3) (depends-on DS-1 AN-6)
    (depends-on DS-2 AN-2) (depends-on DS-2 AN-4) (depends-on DS-2 AN-5)
    (depends-on DS-3 AN-1) (depends-on DS-3 AN-3) (depends-on DS-3 AN-5)
    (depends-on DS-4 DS-3)
    (depends-on DS-5 DS-3)
    (depends-on DS-6 AN-1) (depends-on DS-6 AN-6) (depends-on DS-6 DS-1)
    
    ; ;; Dependències sobre DEV
    ; (depends-on DEV-1 DS-1) (depends-on DEV-1 DS-6)
    ; (depends-on DEV-2 DS-3)
    ; (depends-on DEV-3 DS-2)
    ; (depends-on DEV-4 DS-4) (depends-on DEV-4 DEV-1)
    ; (depends-on DEV-5 DS-6)
    ; (depends-on DEV-6 DS-1) (depends-on DEV-6 DS-5)
    ; (depends-on DEV-7 DEV-1) (depends-on DEV-7 DEV-2) (depends-on DEV-7 DEV-3) 
    ; (depends-on DEV-7 DEV-4) (depends-on DEV-7 DEV-5) (depends-on DEV-7 DEV-6)

    ; ;; Dependències sobre TST
    ; (depends-on TST-1 DEV-1)
    ; (depends-on TST-2 DEV-2)
    ; (depends-on TST-3 DEV-3)
    ; (depends-on TST-4 DEV-4)
    ; (depends-on TST-5 DEV-5)
    ; (depends-on TST-6 DEV-6) (depends-on TST-6 DEV-7)

    ; ;; Dependències sobre DOC
    ; (depends-on DOC-1 AN-1)
    ; (depends-on DOC-2 AN-1) (depends-on DOC-2 AN-2) (depends-on DOC-2 DOC-1)
    ; (depends-on DOC-3 DEV-3)
    ; (depends-on DOC-4 DEV-6)
    ; (depends-on DOC-5 DEV-7)
    ; (depends-on DOC-6 DEV-1) (depends-on DOC-6 DEV-2) (depends-on DOC-6 DEV-3) 
    ; (depends-on DOC-6 DEV-4) (depends-on DOC-6 DEV-5) (depends-on DOC-6 DEV-6) 
    ; (depends-on DOC-6 DEV-7)


    ;; ==========================================
    ;; CONFIGURACIÓ DE L'SPRINT
    ;; ==========================================
    (= (sprint-max-time) 20) 
    (= (sprint-count) 0)
  )

  (:goal
    (and
      (completed AN-1) (completed AN-2) (completed AN-3) 
      (completed AN-4) (completed AN-5) (completed AN-6)

      (completed DS-1) (completed DS-2) (completed DS-3) 
      (completed DS-4) (completed DS-5) (completed DS-6)

    ;   (completed DEV-1) (completed DEV-2) (completed DEV-3) 
    ;   (completed DEV-4) (completed DEV-5) (completed DEV-6) 
    ;   (completed DEV-7)

    ;   (completed TST-1) (completed TST-2) (completed TST-3) 
    ;   (completed TST-4) (completed TST-5) (completed TST-6)

    ;   (completed DOC-1) (completed DOC-2) (completed DOC-3) 
    ;   (completed DOC-4) (completed DOC-5) (completed DOC-6)
    )
  )

  (:metric minimize (sprint-count))
)