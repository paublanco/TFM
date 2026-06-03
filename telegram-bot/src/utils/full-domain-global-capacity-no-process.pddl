(define (domain student-sprints-discrete)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types 
        task student
    )

    (:predicates
        (not-started ?t - task)
        (completed ?t - task)
        (depends-on ?t1 - task ?t2 - task)
        
        (sprint-active)
        (needs-reset ?s - student)

        ;; NOUS PREDICATS PER CONTROLAR EL TEMPS SENSE MATEMÀTIQUES ALS FORALL
        (completed-in-current-sprint ?t - task)
        (time-verified ?t - task ?dep - task ?s - student)
    )

    (:functions
        (task-cost ?t - task)
        (student-capacity ?s - student)
        (student-points-spent ?s - student)
        (sprint-count)

        (sprint-max-time)
        (student-time-spent ?s - student)
        (task-end-time ?t - task)
    )

    ;; --- LÒGICA D'SPRINT ---

    (:action start-sprint
        :parameters ()
        :precondition (not (sprint-active))
        :effect (and 
            (sprint-active)
            (increase (sprint-count) 1)
            (forall (?s - student)
                (needs-reset ?s)
            )
            ;; Netejem l'estat de les tasques d'aquest sprint usant només lògica pura (Sense assign numèrics)
            (forall (?t - task)
                (not (completed-in-current-sprint ?t))
            )
        )
    )

    (:action reset-capacity
        :parameters (?s - student)
        :precondition (and 
            (sprint-active)
            (needs-reset ?s)
        )
        :effect (and
            (not (needs-reset ?s))
            (assign (student-points-spent ?s) 0)
            (assign (student-time-spent ?s) 0)
        )
    )

    (:action end-sprint
        :parameters ()
        :precondition (and 
            (sprint-active)
            (forall (?s - student) (not (needs-reset ?s)))
        )
        :effect (not (sprint-active))
    )

    ;; --- LÒGICA DE TEMPS I TASQUES ---

    (:action sync-time
        :parameters (?s - student ?dep - task)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s))
            (completed-in-current-sprint ?dep)
            (< (student-time-spent ?s) (task-end-time ?dep))
        )
        :effect (assign (student-time-spent ?s) (task-end-time ?dep))
    )

    ;; NOVA ACCIÓ: Comprova que el temps de l'estudiant és correcte per a una dependència
    (:action verify-dependency
        :parameters (?t - task ?dep - task ?s - student)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s))
            (depends-on ?t ?dep)
            (completed ?dep)
            (or
                ;; Si es va fer en un sprint anterior, no afecta al rellotge actual
                (not (completed-in-current-sprint ?dep)) 
                ;; Si es va fer en aquest sprint, cal respectar el seu final temporal
                (>= (student-time-spent ?s) (task-end-time ?dep)) 
            )
        )
        :effect (time-verified ?t ?dep ?s)
    )

    (:action perform-task
        :parameters (?t - task ?s - student)
        :precondition (and
            (sprint-active)
            (not (needs-reset ?s))
            (not-started ?t)
            
            ;; Forall purament lògic. El parser d'ENHSP el llegirà perfectament!
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) 
                    (time-verified ?t ?dep ?s)
                )
            )
            
            (<= (+ (student-points-spent ?s) (task-cost ?t)) (student-capacity ?s))
            (<= (+ (student-time-spent ?s) (task-cost ?t)) (sprint-max-time))
        )
        :effect (and
            (not (not-started ?t))
            (completed ?t)
            (completed-in-current-sprint ?t)
            (increase (student-points-spent ?s) (task-cost ?t))
            (assign (task-end-time ?t) (+ (student-time-spent ?s) (task-cost ?t)))
            (increase (student-time-spent ?s) (task-cost ?t))
        )
    )
)