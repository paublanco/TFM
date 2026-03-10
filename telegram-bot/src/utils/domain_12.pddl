(define (domain domain_12)
    (:requirements :strips :typing :negative-preconditions :numeric-fluents)
    (:types
        task student sprint
    )

    ;; Predicates
    (:predicates
        (completed ?t - task)
        (assigned ?t - task ?s - student)
        (is_predecessor ?t1 - task ?t2 - task) 
        (free ?s - student)
        (sprint-started ?sp - sprint) 
        (assigned-to-sprint ?s - student ?sp - sprint)
        (sprint-open)
    )

    ;; Numeric fluents
    (:functions
        (sprints-number)                       ;; Number of sprints planned
        (student-velocity ?s - student)
        (remaining-student-availability ?s - student)
        (task-cost ?t - task)
    )

    ;; Actions
    ; (:action start_sprint
    ;     :parameters ()
    ;     :precondition () 
    ;     :effect (and 
    ;         (forall (?s - student)
    ;             (and (assign (remaining-student-availability ?s) (student-velocity ?s)))
    ;         )
    ;         (increase (sprints-number) 1)
    ;     )
    ; )
    
    ; (:action start_sprint
    ;     :parameters (?s - student)
    ;     :effect
    ;     (and
    ;         (assign (remaining-student-availability ?s) (student-velocity ?s))
    ;         (increase (sprints-number) 1)
    ;     )
    ; )

    (:action start_sprint
        :parameters (?sp - sprint)
        :precondition (and (not (sprint-started ?sp)) (not (sprint-open)))
        :effect (and
            (increase (sprints-number) 1)
            (sprint-started ?sp)
            (sprint-open)
        )
    )

    (:action end_sprint
        :parameters (?sp - sprint)
        :precondition (sprint-started ?sp)
        :effect (and
            (not (sprint-started ?sp))
            (not (sprint-open))
        )
    )
    
    (:action assign_to_sprint
        :parameters (?s - student ?sp -sprint)
        :precondition (and (sprint-started ?sp) (not (assigned-to-sprint ?s ?sp)))
        :effect (and
            (assign (remaining-student-availability ?s) (student-velocity ?s))
            (assigned-to-sprint ?s ?sp)
        )
    )
 
    (:action assign_task
        :parameters (?t - task ?s - student ?sp - sprint)
        :precondition (and
            (not (completed ?t))
            (free ?s)
            (sprint-started ?sp)
            (not (assigned ?t ?s))
            (>= (remaining-student-availability ?s) (task-cost ?t))
        )
        :effect (and 
            (assigned ?t ?s) 
            (not (free ?s))
            (decrease (remaining-student-availability ?s) (task-cost ?t))  
        )
    )

    (:action complete
        :parameters (?t - task ?s - student ?sp - sprint)
        :precondition (and
            (not (completed ?t))
            (assigned ?t ?s)
            (sprint-started ?sp)
            (forall (?pre - task)
                (or (not (is_predecessor ?pre ?t)) (completed ?pre))
            )
        )
        :effect (and
            (completed ?t)
            (not (assigned ?t ?s))
            (free ?s)
        )
    )
)