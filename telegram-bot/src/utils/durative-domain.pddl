(define (domain tasks-pddlplus)
    (:requirements :typing :fluents :negative-preconditions :universal-preconditions)

    (:types task)

    (:predicates
        (not-started ?t - task)
        (executing ?t - task)
        (completed ?t - task)
        (depends-on ?t1 - task ?t2 - task)
    )

    (:functions
        (task-duration ?t - task)
        (time-spent ?t - task)
    )

    ;; 1. Començar la tasca si les dependències estan completades
    (:action start-task
        :parameters (?t - task)
        :precondition (and
            (not-started ?t)
            (forall (?dep - task)
                (or (not (depends-on ?t ?dep)) (completed ?dep))
            )
        )
        :effect (and
            (not (not-started ?t))
            (executing ?t)
            (assign (time-spent ?t) 0)
        )
    )

    ;; 2. El procés físic: Mentre s'està executant, el temps consumit puja
    (:process do-task
        :parameters (?t - task)
        :precondition (executing ?t)
        :effect (increase (time-spent ?t) (* #t 1.0))
    )

    ;; 3. Acabar la tasca: Només es pot fer quan el temps consumit arriba a la durada
    (:action end-task
        :parameters (?t - task)
        :precondition (and
            (executing ?t)
            (>= (time-spent ?t) (task-duration ?t))
        )
        :effect (and
            (not (executing ?t))
            (completed ?t)
        )
    )
)